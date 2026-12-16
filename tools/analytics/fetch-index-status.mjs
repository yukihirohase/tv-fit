#!/usr/bin/env node
// Search Console の URL 検査 API で、sitemap.xml の各ページが Google にインデックスされているかと、その理由を調べる。
//
//   node tools/analytics/fetch-index-status.mjs [出力先（既定: tools/analytics/out）] [--limit 400]
//
// - URL 検査 API は1プロパティ1日2000件・1分600件まで。1回の実行で調べるのは --limit 件（既定400）にし、
//   前回の結果（出力先の ix_pages.json）を引き継ぐ。まだ調べていないページ → 未登録のページ（古い順）→
//   登録済みで7日以上前に調べたページ（古い順）の順に調べ直すので、毎朝動かせば数日で全ページが新しくなる。
// - 認証は google-auth.mjs（Search Console の読み取り権限だけ）。
// - 出力：ix_meta（取得日時・件数・状態別の件数）と ix_pages（ページ別の結果。TSV）。
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { accessToken } from './google-auth.mjs';

const args = process.argv.slice(2);
const limitAt = args.indexOf('--limit');
const LIMIT = limitAt >= 0 ? Number(args[limitAt + 1]) : 400;
const OUT = path.resolve(args.find((a, i) => !a.startsWith('--') && args[i - 1] !== '--limit') || 'tools/analytics/out');
const SITE = process.env.SC_SITE_URL || 'sc-domain:tv-fit.com';
const ORIGIN = (process.env.INDEX_SITE_ORIGIN || 'https://tv-fit.com').replace(/\/$/, '');
const RECHECK_DAYS = 7;
const CONCURRENCY = 4;
const COLS = ['page', 'verdict', 'coverage', 'indexing', 'robots', 'fetch', 'crawled', 'canonical', 'inspected'];

const clean = (s) => String(s ?? '').replace(/[\t\r\n]+/g, ' ');
const pathOf = (url) => { try { const u = new URL(url); return u.origin === ORIGIN ? decodeURI(u.pathname) : url; } catch { return url; } };
const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

export function sitemapUrls(xml) {
  return [...xml.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1].trim().replace(/&amp;/g, '&'));
}

/** 調べる順：未調査 → 未登録（古い順）→ 登録済みで RECHECK_DAYS 日以上前（古い順）。 */
export function pickTargets(urls, previous, limit, now = Date.now()) {
  const never = [], notIndexed = [], stale = [];
  for (const url of urls) {
    const p = previous.get(pathOf(url));
    if (!p || !p.inspected) never.push(url);
    else if (p.verdict !== 'PASS') notIndexed.push([url, p.inspected]);
    else if (now - Date.parse(p.inspected) >= RECHECK_DAYS * 86400e3) stale.push([url, p.inspected]);
  }
  const byOldest = (a, b) => a[1].localeCompare(b[1]);
  return [...never, ...notIndexed.sort(byOldest).map((x) => x[0]), ...stale.sort(byOldest).map((x) => x[0])].slice(0, limit);
}

async function inspect(auth, url) {
  for (let attempt = 0; ; attempt++) {
    const res = await fetch('https://searchconsole.googleapis.com/v1/urlInspection/index:inspect', {
      method: 'POST',
      headers: { authorization: `Bearer ${auth.token}`, 'content-type': 'application/json' },
      // 状態名は英語のまま受け取る（ダッシュボードで日本語にする。翻訳文は変わることがあるため）
      body: JSON.stringify({ inspectionUrl: url, siteUrl: SITE, languageCode: 'en-US' }),
    });
    const j = await res.json().catch(() => ({}));
    if (res.ok) return j.inspectionResult?.indexStatusResult || {};
    const msg = j.error?.message || res.status;
    if ((res.status === 429 || res.status >= 500) && attempt < 3) { await sleep(2000 * 2 ** attempt); continue; }
    if (res.status === 429) { const e = new Error(`URL 検査 API の上限に達しました（${msg}）。1日2000件までです。`); e.quota = true; throw e; }
    if (res.status === 403 && /has not been used|is disabled|SERVICE_DISABLED/i.test(JSON.stringify(j))) throw new Error(`Google Search Console API が有効になっていません（${msg}）。`);
    if (res.status === 403) throw new Error(`Search Console の権限がありません（${msg}）。${auth.who} が ${SITE} のユーザーになっているか確認してください。`);
    throw new Error(`URL 検査 API エラー（${url}：${msg}）`);
  }
}

async function readPrevious() {
  try {
    const doc = JSON.parse(await readFile(path.join(OUT, 'ix_pages.json'), 'utf8'));
    const cols = doc.cols.split('\t');
    return new Map(doc.rows.split('\n').filter(Boolean).map((line) => {
      const v = line.split('\t'), o = Object.fromEntries(cols.map((c, i) => [c, v[i] ?? '']));
      return [o.page, o];
    }));
  } catch { return new Map(); }
}

async function main() {
  const res = await fetch(`${ORIGIN}/sitemap.xml`);
  if (!res.ok) throw new Error(`sitemap.xml を取得できません（${res.status}）`);
  const urls = sitemapUrls(await res.text());
  if (!urls.length) throw new Error('sitemap.xml にURLがありません');
  const auth = await accessToken();
  const previous = await readPrevious();
  const targets = pickTargets(urls, previous, LIMIT);

  const results = new Map(previous);
  let next = 0, done = 0, stopped = null;
  await Promise.all(Array.from({ length: CONCURRENCY }, async () => {
    while (!stopped && next < targets.length) {
      const url = targets[next++];
      try {
        const r = await inspect(auth, url);
        const canonical = r.googleCanonical && r.googleCanonical !== url ? pathOf(r.googleCanonical) : '';
        results.set(pathOf(url), {
          page: pathOf(url), verdict: r.verdict || '', coverage: r.coverageState || '', indexing: r.indexingState || '',
          robots: r.robotsTxtState || '', fetch: r.pageFetchState || '', crawled: r.lastCrawlTime || '', canonical,
          inspected: new Date().toISOString(),
        });
        done++;
      } catch (e) {
        stopped = e;
      }
    }
  }));
  if (stopped && !stopped.quota && done === 0) throw stopped;

  // sitemap にあるページだけを残す（外したページの古い結果は出さない）
  const rows = urls.map((url) => results.get(pathOf(url)) || { page: pathOf(url) });
  const counts = {};
  for (const r of rows) { const k = r.inspected ? (r.coverage || r.verdict || 'unknown') : 'not_inspected'; counts[k] = (counts[k] || 0) + 1; }
  const meta = {
    source: 'url_inspection', site: SITE, fetched_at: new Date().toISOString(), sitemap_count: urls.length,
    inspected_now: done, indexed: rows.filter((r) => r.verdict === 'PASS').length, not_inspected: counts.not_inspected || 0,
    counts, ...(stopped ? { stopped: stopped.message } : {}),
  };
  const pages = { cols: COLS.join('\t'), rows: rows.map((r) => COLS.map((c) => clean(r[c])).join('\t')).join('\n'), count: rows.length };

  await mkdir(OUT, { recursive: true });
  await writeFile(path.join(OUT, 'ix_meta.json'), JSON.stringify(meta));
  await writeFile(path.join(OUT, 'ix_pages.json'), JSON.stringify(pages));
  console.log(`URL 検査：sitemap ${urls.length}件のうち ${done}件を調べました（登録済み ${meta.indexed}件・未調査 ${meta.not_inspected}件）。${OUT} に書き出しました`);
  for (const [k, n] of Object.entries(counts).sort((a, b) => b[1] - a[1])) console.log(`  ${k}: ${n}`);
  if (stopped) console.log(`途中で止めました：${stopped.message}`);
}

if (import.meta.url === `file://${process.argv[1]}` || process.argv[1]?.endsWith('fetch-index-status.mjs')) {
  main().catch((e) => { console.error(e.message || e); process.exit(1); });
}
