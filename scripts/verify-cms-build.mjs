import assert from 'node:assert/strict';
import { readFile, stat } from 'node:fs/promises';
import { resolve } from 'node:path';
import { Miniflare, convertV4MiniflareOptions } from 'miniflare';

const workerPath = resolve('dist/server/index.js');
const source = await readFile(workerPath, 'utf8');
const fixtureSecret = `emdash_enc_v1_${'A'.repeat(43)}`;
assert(source.startsWith('// TV FIT Sites Worker:'), 'Sites Worker marker is missing');
assert(!source.includes(fixtureSecret), 'verification secret leaked into the Worker');
assert((await stat(workerPath)).size < 25 * 1024 * 1024, 'Worker exceeds the 25 MiB package budget');

const miniflare = new Miniflare(convertV4MiniflareOptions({
  modules: true,
  scriptPath: workerPath,
  compatibilityDate: '2026-11-08',
  compatibilityFlags: ['nodejs_compat'],
  d1Databases: { DB: 'tv-fit-build-verification' },
  r2Buckets: ['MEDIA'],
  bindings: {
    EMDASH_ENCRYPTION_KEY: fixtureSecret,
    EMDASH_SITE_URL: 'https://tv-fit.com',
    PUBLIC_SITE_URL: 'https://tv-fit.com',
    PUBLIC_INDEXING_ENABLED: 'false',
  },
}));

try {
  const request = path => miniflare.dispatchFetch(`https://tv-fit.com${path}`);

  const home = await request('/');
  assert.equal(home.status, 200);
  const homeHtml = await home.text();
  for (const manufacturer of ['SONY', 'Panasonic', 'SHARP', 'TVS REGZA', 'LG', 'Hisense', 'TCL']) {
    assert(homeHtml.includes(manufacturer), `homepage is missing ${manufacturer}`);
  }
  assert(homeHtml.includes('data-model-search-open'), 'homepage must offer the model search');
  const searchIndex = await request('/search-index.json');
  assert.equal(searchIndex.status, 200);
  assert(Array.isArray((await searchIndex.json()).items), 'model search index is malformed');
  assert(homeHtml.includes('<meta name="robots" content="index, follow">'), 'production homepage must be indexable');
  assert(homeHtml.includes('<link rel="canonical" href="https://tv-fit.com/">'), 'production canonical URL is missing');

  const stylesheetPath = homeHtml.match(/href="([^\"]+\.css)"/)?.[1];
  assert(stylesheetPath, 'homepage stylesheet is missing');
  const stylesheet = await request(stylesheetPath);
  assert.equal(stylesheet.status, 200);
  assert.match(stylesheet.headers.get('content-type') ?? '', /^text\/css\b/);
  assert((await stylesheet.text()).startsWith('/*! tailwindcss'), 'stylesheet was not decoded as CSS text');

  const robots = await request('/robots.txt');
  assert.equal(robots.status, 200);
  assert.match(robots.headers.get('content-type') ?? '', /^text\/plain\b/);
  assert((await robots.text()).includes('Sitemap: https://tv-fit.com/sitemap.xml'), 'production robots.txt is missing its sitemap');

  const manufacturer = await request('/sony/');
  assert.equal(manufacturer.status, 200);
  assert((await manufacturer.text()).includes('型番データを準備中です'));

  const missing = await request('/sony/not-a-real-model/');
  assert.equal(missing.status, 404);

  // スタンド・壁掛け金具のページ：データが空なら入口は表示するがインデックスせず、存在しない商品・サイズは 404。
  const standsHub = await request('/stands/');
  assert.equal(standsHub.status, 200);
  assert((await standsHub.text()).includes('<meta name="robots" content="noindex, follow">'), 'empty /stands/ must stay noindex');
  assert.equal((await request('/stands/not-a-real-stand/')).status, 404);
  assert.equal((await request('/stands/size/55/')).status, 404);
  assert.equal((await request('/stands/type/not-a-use/')).status, 404);

  const setup = await request('/_emdash/api/setup/status');
  assert.equal(setup.status, 200);
  const setupText = await setup.text();
  assert(/setup|admin|complete|required/i.test(setupText), 'EmDash setup status response is missing');

  const authMode = await request('/_emdash/api/auth/mode');
  assert.equal(authMode.status, 200, 'public auth mode endpoint must work without a session');
  const passkeyOptions = await miniflare.dispatchFetch('https://tv-fit.com/_emdash/api/auth/passkey/options', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: 'https://tv-fit.com', 'X-Emdash-Request': '1' },
    body: '{}',
  });
  assert.equal(passkeyOptions.status, 200, 'public passkey endpoint must work without a session');
  const adminCandidates = await Promise.all(
    ['/_emdash/admin/', '/_emdash/admin/setup/', '/_emdash/admin/login/'].map(async path => {
      const response = await request(path);
      return { path, status: response.status, text: await response.text() };
    }),
  );
  assert(
    adminCandidates.some(result => [200, 302, 303, 307, 308].includes(result.status) && /emdash|setup|admin/i.test(result.text)),
    `EmDash admin entrypoints were unavailable: ${adminCandidates.map(result => `${result.path}=${result.status}`).join(', ')}`,
  );

  const privateObject = await request('/_emdash/api/media/file/__tvfit_private_sessions__/example/');
  assert.equal(privateObject.status, 404);
  assert.equal(privateObject.headers.get('cache-control'), 'no-store');

  const database = await miniflare.getD1Database('DB');
  const collections = await database.prepare('SELECT slug FROM _emdash_collections ORDER BY slug').all();
  assert.deepEqual(collections.results.map(row => row.slug), ['compatibility', 'stands', 'televisions']);
  const contentTables = await database
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('ec_televisions', 'ec_stands', 'ec_compatibility') ORDER BY name")
    .all();
  assert.deepEqual(contentTables.results.map(row => row.name), ['ec_compatibility', 'ec_stands', 'ec_televisions']);
  for (const table of ['ec_televisions', 'ec_stands', 'ec_compatibility']) {
    const content = await database.prepare(`SELECT COUNT(*) AS count FROM ${table}`).first();
    assert.equal(Number(content?.count ?? -1), 0, `production seed must not contain sample ${table}`);
  }

  console.log('EmDash Worker verification passed: public UI, CMS setup, empty seed, and private sessions.');
} finally {
  await miniflare.dispose();
}
