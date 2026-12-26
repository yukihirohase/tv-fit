import { afterEach, describe, expect, it, vi } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { load } from 'cheerio';
import { loadCatalog } from '../src/lib/csv';
import { televisionPath, type Catalog } from '../src/lib/data';
import { summaryFromCatalog } from '../src/lib/compatibility-summary';
import {
  readStandFits, readStandSummary, standFitsFromCatalog, standSummaryFromCatalog, standSummarySql, type StandDatabase,
} from '../src/lib/stand-compatibility';
import {
  fitTotal, groupFitsByManufacturer, isIndexableSizeBand, sizeBandLabel, sizeBandOf, sizeBands, sizePath, standDescription, standList,
  standPath, standTitle, televisionsInBand, useGroups, usePath,
} from '../src/lib/stand-pages';
import { llmsTxt, sitemapEntries } from '../src/lib/sitemap';
import { getManufacturers } from '../src/lib/manufacturers';

const catalog = loadCatalog();
const tvSummary = summaryFromCatalog(catalog);
const standSummary = standSummaryFromCatalog(catalog);
afterEach(() => vi.unstubAllEnvs());

const busiest = standList(catalog.stands, standSummary)[0]!;

describe('stand summary', () => {
  it('counts only confirmed and candidate rows per product', () => {
    const counts = standSummary.get(busiest.stand.id)!;
    const rows = catalog.compatibility.filter(entry => entry.stand_id === busiest.stand.id);
    expect(counts.confirmed).toBe(rows.filter(entry => entry.status === 'confirmed').length);
    expect(counts.candidate).toBe(rows.filter(entry => entry.status === 'candidate').length);
    expect(counts.latestCheckedAt).toBe(rows.filter(entry => entry.status === 'confirmed' || entry.status === 'candidate').map(entry => entry.checked_at!).sort().at(-1));
  });

  it('narrows the counts to the given televisions', () => {
    const band = sizeBands.find(item => item.slug === '55')!;
    const ids = televisionsInBand(band, catalog.televisions).map(tv => tv.id);
    const narrow = standSummaryFromCatalog(catalog, ids);
    expect(fitTotal(narrow.get(busiest.stand.id))).toBeLessThanOrEqual(fitTotal(standSummary.get(busiest.stand.id)));
    expect(fitTotal(narrow.get(busiest.stand.id))).toBe(catalog.compatibility.filter(entry => entry.stand_id === busiest.stand.id
      && ids.includes(entry.television_id) && (entry.status === 'confirmed' || entry.status === 'candidate')).length);
  });

  it('builds a SQL filter only from valid IDs', () => {
    expect(standSummarySql(['sony-k-55xr50', "x'); DROP TABLE x; --"])).toContain(`television_id IN ('sony-k-55xr50')`);
    expect(standSummarySql(["'"])).toContain('AND 0');
    expect(standSummarySql()).not.toContain('television_id IN');
  });

  it('reads D1 rows and ignores malformed ones', async () => {
    const db: StandDatabase = {
      prepare: () => ({
        all: async <T>() => ({ results: [
          { stand_id: 'a', compatibility_status: 'confirmed', n: 3, latest_checked_at: '2026-01-02', has_evidence: 1 },
          { stand_id: 'a', compatibility_status: 'candidate', n: 2, latest_checked_at: '2026-02-01', has_evidence: 0 },
          { stand_id: 'b', compatibility_status: 'unknown', n: 9, latest_checked_at: null, has_evidence: 0 },
          { stand_id: 'BAD ID', compatibility_status: 'confirmed', n: 1, latest_checked_at: null, has_evidence: 1 },
        ] as T[] }),
        bind: () => ({ all: async <T>() => ({ results: [
          { television_id: 'tv-1', compatibility_status: 'confirmed', checked_at: '2026-01-02', has_evidence: 1 },
          { television_id: 'tv-2', compatibility_status: 'incompatible', checked_at: '2026-01-02', has_evidence: 1 },
          { television_id: 'tv-3', compatibility_status: 'candidate', checked_at: 'bad', has_evidence: 0 },
        ] as T[] }) }),
      }),
    };
    expect([...await readStandSummary(db)]).toEqual([['a', { confirmed: 3, candidate: 2, latestCheckedAt: '2026-02-01', hasEvidence: true }]]);
    expect(await readStandFits(db, 'a')).toEqual([
      { television_id: 'tv-1', status: 'confirmed', checked_at: '2026-01-02', hasEvidence: true },
      { television_id: 'tv-3', status: 'candidate', checked_at: null, hasEvidence: false },
    ]);
  });
});

describe('stand page helpers', () => {
  it('places every registered television in exactly one size band', () => {
    for (const tv of catalog.televisions) {
      if (tv.screen_inches === null) continue;
      expect(sizeBands.filter(band => sizeBandOf(tv.screen_inches) === band)).toHaveLength(1);
    }
  });

  it('labels a band from the registered sizes', () => {
    const tvs = [
      { ...catalog.televisions[0]!, screen_inches: 40 },
      { ...catalog.televisions[0]!, screen_inches: 43 },
    ];
    expect(sizeBandLabel(sizeBands.find(band => band.slug === '43')!, tvs)).toBe('40〜43型');
    expect(sizeBandLabel(sizeBands.find(band => band.slug === '55')!, [{ ...catalog.televisions[0]!, screen_inches: 55 }])).toBe('55型');
    expect(sizeBandLabel(sizeBands.find(band => band.slug === '32')!, [])).toBe('36型以下');
  });

  it('lists only products with compatible televisions, most compatible first', () => {
    const list = standList(catalog.stands, standSummary);
    expect(list.every(item => fitTotal(item.counts) > 0)).toBe(true);
    for (let i = 1; i < list.length; i += 1) expect(fitTotal(list[i - 1]!.counts)).toBeGreaterThanOrEqual(fitTotal(list[i]!.counts));
  });

  it('groups a product’s televisions by manufacturer and sorts by size', () => {
    const fits = standFitsFromCatalog(catalog.compatibility, busiest.stand.id);
    const groups = groupFitsByManufacturer(fits, catalog.televisions);
    expect(groups.reduce((sum, group) => sum + group.items.length, 0)).toBe(fitTotal(busiest.counts));
    for (const group of groups) {
      const sizes = group.items.map(item => item.television.screen_inches ?? 0);
      expect(sizes).toEqual([...sizes].sort((a, b) => a - b));
    }
  });

  it('writes titles and descriptions from the counts shown', () => {
    const { stand } = busiest;
    expect(standTitle(stand, 12)).toBe(`${stand.manufacturer} ${stand.sku} 対応テレビ一覧（12機種）｜TV FIT`);
    const description = standDescription(stand, { confirmed: 10, candidate: 2 }, '43〜65型', ['SONY', 'LG']);
    expect(description).toContain('対応するテレビ12機種（43〜65型、SONY・LG）');
    expect(description).toContain('メーカー確認済み10機種・仕様上適合2機種');
  });

  it('does not collide with manufacturer URLs', () => {
    for (const manufacturer of getManufacturers(catalog.televisions)) expect(manufacturer.url).not.toBe('/stands/');
  });
});

describe('sitemap and llms.txt', () => {
  it('lists indexable product, size and use pages', () => {
    const paths = sitemapEntries(catalog.televisions, tvSummary, catalog.stands, standSummary).map(entry => entry.path);
    expect(paths).toContain('/stands/');
    expect(paths).toContain(standPath(busiest.stand));
    expect(paths).toContain('/stands/size/55/');
    expect(paths).toContain('/stands/type/wall-close/');
    // 商品が1件だけの用途はインデックスしない。
    const single = useGroups.find(group => standList(catalog.stands, standSummary, { filter: (_, spec) => spec?.style === group.style }).length === 1);
    if (single) expect(paths).not.toContain(usePath(single));
    expect(new Set(paths).size).toBe(paths.length);
    for (const band of sizeBands) {
      if (paths.includes(sizePath(band))) expect(isIndexableSizeBand(band, catalog.televisions, tvSummary)).toBe(true);
    }
  });

  it('adds no product pages without compatibility data', () => {
    const paths = sitemapEntries(catalog.televisions, tvSummary, catalog.stands, new Map()).map(entry => entry.path);
    expect(paths.filter(path => path === '/stands/' || path.startsWith('/stands/type/') || /^\/stands\/[a-z0-9-]+\/$/u.test(path))).toEqual([]);
  });

  it('mentions the product pages in llms.txt only when indexing is enabled', () => {
    expect(llmsTxt(catalog.televisions, tvSummary, 'https://tv-fit.com', true, catalog.stands, standSummary)).toContain('https://tv-fit.com/stands/');
    expect(llmsTxt(catalog.televisions, tvSummary, 'https://tv-fit.com', false, catalog.stands, standSummary)).not.toContain('## スタンド・壁掛け金具から探す');
  });
});

describe('stand pages', () => {
  const now = new Date('2026-12-14T00:00:00Z');
  const props = (extra: Record<string, unknown> = {}) => ({ catalog, summary: standSummary, offers: new Map(), now, ...extra });
  const enableIndexing = () => {
    vi.stubEnv('PUBLIC_SITE_URL', 'https://tv-fit.com');
    vi.stubEnv('PUBLIC_INDEXING_ENABLED', 'true');
  };

  it('renders a product page listing each compatible television with a link to its card', async () => {
    enableIndexing();
    const { default: Page } = await import('../src/pages/stands/[stand].astro');
    const container = await AstroContainer.create();
    const fits = standFitsFromCatalog(catalog.compatibility, busiest.stand.id);
    const $ = load(await container.renderToString(Page, {
      params: { stand: busiest.stand.id }, props: props({ fits, directIds: null }),
      request: new Request(`https://tv-fit.com${standPath(busiest.stand)}`),
    }));
    expect($('tr[data-fit-model]').length).toBe($('.stand-fit-table tbody tr').length);
    expect($('title').text()).toBe(standTitle(busiest.stand, fits.length));
    expect($('meta[name=robots]').attr('content')).toBe('index, follow');
    expect($('link[rel=canonical]').attr('href')).toBe(`https://tv-fit.com${standPath(busiest.stand)}`);
    expect($('h1').text()).toBe(busiest.stand.sku);
    const links = $('.stand-fit-table tbody a').map((_, node) => $(node).attr('href')).get();
    expect(links).toHaveLength(fits.length);
    const tv = catalog.televisions.find(item => item.id === fits[0]!.television_id)!;
    expect(links).toContain(`${televisionPath(tv)}#stand-${busiest.stand.id}`);
    expect($('.stand-sizes a').length).toBeGreaterThan(0);
    const ld = JSON.parse($('script[type="application/ld+json"]').text());
    expect(JSON.stringify(ld)).toContain(busiest.stand.sku);
  });

  it('keeps a product page without compatible televisions out of the index', async () => {
    enableIndexing();
    const { default: Page } = await import('../src/pages/stands/[stand].astro');
    const container = await AstroContainer.create();
    const $ = load(await container.renderToString(Page, {
      params: { stand: busiest.stand.id }, props: props({ fits: [], directIds: null }),
      request: new Request(`https://tv-fit.com${standPath(busiest.stand)}`),
    }));
    expect($('meta[name=robots]').attr('content')).toBe('noindex, follow');
    expect($('.empty-state').text()).toContain('確認中');
  });

  it('renders a size page counting only televisions of that size', async () => {
    enableIndexing();
    const band = sizeBands.find(item => item.slug === '65')!;
    const ids = televisionsInBand(band, catalog.televisions).map(tv => tv.id);
    const { default: Page } = await import('../src/pages/stands/size/[size].astro');
    const container = await AstroContainer.create();
    const $ = load(await container.renderToString(Page, {
      params: { size: '65' }, props: props({ summary: standSummaryFromCatalog(catalog, ids), allSummary: standSummary, tvSummary }),
      request: new Request('https://tv-fit.com/stands/size/65/'),
    }));
    expect($('title').text()).toBe('65型テレビに対応するテレビスタンド・壁掛け金具｜TV FIT');
    expect($('meta[name=robots]').attr('content')).toBe('index, follow');
    expect($('#televisions a').length).toBe(ids.length);
    expect($('#stands .stand-list-card').length + $('#wall .stand-list-card').length).toBeGreaterThan(0);
    expect($('.stand-browse [aria-current=page]').attr('href')).toBe('/stands/size/65/');
  });

  it('renders a use page and the hub', async () => {
    enableIndexing();
    const container = await AstroContainer.create();
    const { default: UsePage } = await import('../src/pages/stands/type/[use].astro');
    const $use = load(await container.renderToString(UsePage, {
      params: { use: 'wall-close' }, props: props(), request: new Request('https://tv-fit.com/stands/type/wall-close/'),
    }));
    expect($use('h1').text()).toBe('壁寄せテレビスタンド');
    expect($use('.stand-list-card a').first().attr('href')).toMatch(/^\/stands\/[a-z0-9-]+\/$/u);
    const { default: Hub } = await import('../src/pages/stands/index.astro');
    const $hub = load(await container.renderToString(Hub, { props: props(), request: new Request('https://tv-fit.com/stands/') }));
    // JS が無くても全商品が見えるよう、「もっと見る」はサーバーでは商品を隠さない。
    expect($hub('[data-finder-next]').is('[hidden]')).toBe(true);
    expect($hub('.stand-list-card[hidden]').length).toBe(0);
    const hrefs = $hub('a').map((_, node) => $hub(node).attr('href')).get();
    expect(hrefs).toContain('/stands/size/55/');
    expect(hrefs).toContain('/stands/type/wall-close/');
    expect(hrefs).toContain(standPath(busiest.stand));
  });

  it('returns not found for an unknown size or use', async () => {
    const container = await AstroContainer.create();
    const empty: Catalog = { televisions: [], stands: [], compatibility: [] };
    const { default: SizePage } = await import('../src/pages/stands/size/[size].astro');
    // 一覧に無いサイズ・用途は 404 ページへ書き換える（テスト用のコンテナには 404 ページが無いので、書き換えの試みで確かめる）。
    await expect(container.renderToString(SizePage, { params: { size: '999' }, props: { catalog: empty }, request: new Request('https://tv-fit.com/stands/size/999/') })).rejects.toThrow('/404');
    const { default: UsePage } = await import('../src/pages/stands/type/[use].astro');
    await expect(container.renderToString(UsePage, { params: { use: 'nope' }, props: { catalog: empty }, request: new Request('https://tv-fit.com/stands/type/nope/') })).rejects.toThrow('/404');
  });
});
