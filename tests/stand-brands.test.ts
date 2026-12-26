import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { load } from 'cheerio';
import { loadCatalog } from '../src/lib/csv';
import { summaryFromCatalog } from '../src/lib/compatibility-summary';
import { readStandBandCounts, standBandCountsFromCatalog, standBandSql, standSummaryFromCatalog, type StandDatabase } from '../src/lib/stand-compatibility';
import { bandFacts, bandTotal, brandFaq, brandPath, isLargeBand, standBrands, tableBands } from '../src/lib/stand-brands';
import { fitTotal, sizeBandOf, sizeBands, standList, televisionsInBand } from '../src/lib/stand-pages';
import { llmsTxt, sitemapEntries } from '../src/lib/sitemap';
import type { Television } from '../src/lib/data';

const catalog = loadCatalog();
const summary = standSummaryFromCatalog(catalog);
const tvSummary = summaryFromCatalog(catalog);
const bandOf = (tv: Television) => sizeBandOf(tv.screen_inches)?.slug ?? null;
const countsOf = (manufacturer: string) => standBandCountsFromCatalog(catalog.compatibility, catalog.stands.filter(stand => stand.manufacturer === manufacturer).map(stand => stand.id), catalog.televisions, bandOf);
const now = new Date('2026-12-26T00:00:00Z');
beforeEach(() => { vi.stubEnv('PUBLIC_SITE_URL', 'https://tv-fit.com'); vi.stubEnv('PUBLIC_INDEXING_ENABLED', 'true'); });
afterEach(() => vi.unstubAllEnvs());

describe('ブランド別の対応表', () => {
  it('画面サイズ別の機種数の合計は、製品ごとの対応テレビ数と一致する', () => {
    const bands = tableBands(catalog.televisions);
    for (const brand of standBrands) {
      const items = standList(catalog.stands.filter(stand => stand.manufacturer === brand.manufacturer), summary);
      expect(items.length).toBeGreaterThan(1);
      const counts = countsOf(brand.manufacturer);
      for (const item of items) expect(bands.reduce((sum, { band }) => sum + bandTotal(counts, item.stand.id, band), 0)).toBe(fitTotal(item.counts));
    }
  });

  it('SQL には検証済みのIDだけを入れ、不正な行は無視する', async () => {
    const tvs = [catalog.televisions[0]!, { ...catalog.televisions[0]!, id: "x') --" }];
    const sql = standBandSql(['equals-v4', "a'b"], tvs, bandOf)!;
    expect(sql).toContain(`stand_id IN ('equals-v4')`);
    expect(sql).not.toContain('--');
    expect(standBandSql([], tvs, bandOf)).toBeNull();
    const db = { prepare: () => ({ all: async () => ({ results: [
      { stand_id: 'equals-v4', compatibility_status: 'confirmed', band: '55', n: 2 },
      { stand_id: 'equals-v4', compatibility_status: 'candidate', band: '55', n: 3 },
      { stand_id: 'equals-v4', compatibility_status: 'candidate', band: null, n: 9 },
      { stand_id: 'equals-v4', compatibility_status: 'incompatible', band: '55', n: 9 },
    ] }) }) } as unknown as StandDatabase;
    expect((await readStandBandCounts(db, ['equals-v4'], tvs, bandOf)).get('equals-v4')).toEqual(new Map([['55', { confirmed: 2, candidate: 3 }]]));
  });

  it('対応表ページを表示し、製品ページへつなぐ', async () => {
    const { default: Page } = await import('../src/pages/stands/maker/[maker].astro');
    const container = await AstroContainer.create();
    for (const brand of standBrands) {
      const path = brandPath(brand);
      const html = await container.renderToString(Page, { params: { maker: brand.slug }, props: { catalog, summary, bandCounts: countsOf(brand.manufacturer), offers: new Map(), now }, request: new Request(`https://tv-fit.com${path}`) });
      const $ = load(html);
      const items = standList(catalog.stands.filter(stand => stand.manufacturer === brand.manufacturer), summary);
      expect($('meta[name=robots]').attr('content')).toBe('index, follow');
      expect($('link[rel=canonical]').attr('href')).toBe(`https://tv-fit.com${path}`);
      expect($('title').text()).toContain('テレビ対応表');
      expect($('.stand-chart tbody tr').length).toBe(items.length);
      expect($('.stand-browse [aria-current=page]').attr('href')).toBe(path);
      expect($('.faq').text()).toContain(brandFaq(brand, items, countsOf(brand.manufacturer), catalog.televisions)[0]!.question);
    }
    await expect(container.renderToString(Page, { params: { maker: 'nope' }, props: { catalog }, request: new Request('https://tv-fit.com/stands/maker/nope/') })).rejects.toThrow('/404');
  });

  it('サイトマップと llms.txt に載せる', () => {
    const paths = sitemapEntries(catalog.televisions, tvSummary, catalog.stands, summary).map(entry => entry.path);
    for (const brand of standBrands) {
      expect(paths).toContain(brandPath(brand));
      expect(llmsTxt(catalog.televisions, tvSummary, 'https://tv-fit.com', true, catalog.stands, summary)).toContain(brandPath(brand));
    }
  });
});

describe('75型以上の壁掛けの比較', () => {
  it('重量の範囲と VESA の機種数を、値のあるテレビだけから数える', () => {
    const tv = catalog.televisions[0]!;
    const make = (weight_kg: number | null, vesa: number | null) => ({ ...tv, weight_kg, vesa_width_mm: vesa, vesa_height_mm: vesa });
    expect(bandFacts([make(30, 400), make(20, 400), make(40, 300), make(null, null)])).toEqual({
      weights: { min: 20, median: 30, max: 40, count: 3 }, vesa: [{ pattern: '400×400', count: 2 }, { pattern: '300×300', count: 1 }],
    });
    expect(bandFacts([make(null, null)])).toEqual({ weights: null, vesa: [] });
  });

  it('75・85・100型のページだけに比較表を出す', async () => {
    const { default: Page } = await import('../src/pages/stands/size/[size].astro');
    const container = await AstroContainer.create();
    for (const slug of ['65', '75', '85', '100']) {
      const band = sizeBands.find(item => item.slug === slug)!;
      const narrow = standSummaryFromCatalog(catalog, televisionsInBand(band, catalog.televisions).map(tv => tv.id));
      const html = await container.renderToString(Page, { params: { size: slug }, props: { catalog, summary: narrow, allSummary: summary, tvSummary, offers: new Map(), now }, request: new Request(`https://tv-fit.com/stands/size/${slug}/`) });
      const $ = load(html);
      expect($('.wall-compare').length).toBe(isLargeBand(band) ? 1 : 0);
      if (!isLargeBand(band)) continue;
      expect($('.wall-compare tbody tr').length).toBe($('#wall .stand-list-card').length);
      expect($('title').text()).toContain('壁掛け金具');
      expect($('.wall-guide').text()).toContain('壁の下地');
    }
  });
});
