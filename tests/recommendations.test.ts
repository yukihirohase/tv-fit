import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { loadCatalog } from '../src/lib/csv';
import type { Compatibility, Stand } from '../src/lib/data';
import type { Offer } from '../src/lib/offers';
import { categoryOf, conclusionItems, recommend, type CandidateEntry } from '../src/lib/recommendations';
import { parseCsv, parseStandSpecs, standSpec, type StandSpec } from '../src/lib/stand-specs';

const fixtures = loadCatalog(resolve('fixtures/catalog'), { allowFixtures: true });
const tv = { ...fixtures.televisions[0]!, weight_kg: 20 };
const now = new Date('2026-11-28T03:00:00Z');
const base = fixtures.stands[0]!;
const stand = (id: string, overrides: Partial<Stand> = {}): Stand => ({ ...base, id, sku: id.toUpperCase(), stand_type: 'floor', max_weight_kg: 40, ...overrides });
const compat = (standId: string, status: Compatibility['status']): Compatibility => ({ television_id: tv.id, stand_id: standId, status, evidence_type: status === 'confirmed' ? 'manufacturer_individual' : 'specification', evidence_url: 'https://www.sanwa.co.jp/', checked_at: '2026-11-01', notes: 'x' });
const offer = (standId: string, price: number | null, availability: Offer['availability'] = 'in_stock', shop = 'sanwa_direct', fresh = true): Offer => ({
  stand_id: standId, shop, url: `https://direct.sanwa.co.jp/ItemPage/${standId}`, price_jpy: price, availability, image_url: null, mpn: null,
  checked_at: now.toISOString(), last_success_at: fresh ? new Date(now.getTime() - 3600e3).toISOString() : '2026-11-01T00:00:00Z',
  missing_count: 0, error_count: 0, last_error: null, affiliate_url: null, pv_img_url: null,
});
const entry = (s: Stand, status: Compatibility['status'], offers: Offer[] = []): CandidateEntry => ({ stand: s, compatibility: compat(s.id, status), offer: offers[0] ?? null, offers });
const spec = (style: StandSpec['style'], oneLiner: string | null = null): StandSpec => ({ style, heightAdjust: null, minInches: null, maxInches: null, depthMinMm: null, depthMaxMm: null, heightMinMm: null, heightMaxMm: null, bracketCenterMinMm: null, bracketCenterMaxMm: null, tilt: null, swivel: null, wallDistanceMm: null, casters: null, shelf: null, oneLiner });

describe('conclusion block', () => {
  it('applies the agreed order: confirmed, in stock, 20% load margin, sales rank, price', () => {
    const specs = new Map<string, StandSpec>();
    const make = (id: string, status: Compatibility['status'], offers: Offer[] = [], weight = 40) => { specs.set(id, spec('wall_close')); return entry(stand(id, { max_weight_kg: weight }), status, offers); };
    const ranks = new Map<string, number>([['A', 1], ['B', 2], ['C', 3], ['D', 4], ['E', 5]]);
    const run = (entries: CandidateEntry[]) => recommend(tv, entries, id => specs.get(id) ?? null, sku => ranks.get(sku) ?? null, now).picks[0]!.entry.stand.id;
    // 1. 確認済みが、売れ筋1位の仕様上適合より優先
    expect(run([make('a', 'candidate'), make('b', 'confirmed')])).toBe('b');
    // 2. 在庫ありが在庫なしより優先
    expect(run([make('a', 'confirmed', [offer('a', 1000, 'out_of_stock')]), make('b', 'confirmed', [offer('b', 2000)])])).toBe('b');
    // 3. 耐荷重の余裕 20%（本体20kg → 4kg以上）
    expect(run([make('a', 'confirmed', [], 23), make('b', 'confirmed', [], 24)])).toBe('b');
    // 4. 売れ筋順
    expect(run([make('c', 'confirmed'), make('b', 'confirmed')])).toBe('b');
    // 5. 同じ順位なら安い順
    ranks.delete('D'); ranks.delete('E');
    expect(run([make('d', 'confirmed', [offer('d', 9000)]), make('e', 'confirmed', [offer('e', 8000)])])).toBe('e');
  });

  it('groups by installation type, skips unlisted statuses and discontinued items, and finds the cheapest shown price', () => {
    const specs = new Map<string, StandSpec>([['w', spec('wall_close', '壁際に')], ['c', spec('floor_caster')], ['t', spec('tabletop')], ['m', spec('wall_fixed')], ['x', spec('floor')], ['u', spec('wall_close')], ['d', spec('wall_close')]]);
    const entries = [
      entry(stand('w'), 'candidate', [offer('w', 30000)]),
      entry(stand('c'), 'confirmed', [offer('c', 20000), offer('c', 18000, 'in_stock', 'yahoo_sanwa')]),
      entry(stand('t', { stand_type: 'tabletop' }), 'candidate'),
      entry(stand('m', { stand_type: 'wall' }), 'confirmed', [offer('m', 9000, 'in_stock', 'sanwa_direct', false)]),
      entry(stand('x'), 'confirmed', [offer('x', 15000)]),
      entry(stand('u'), 'unknown', [offer('u', 100)]),
      entry(stand('d'), 'confirmed', [offer('d', 200, 'discontinued')]),
    ];
    const result = recommend(tv, entries, id => specs.get(id) ?? null, () => null, now);
    expect(result.picks.map(pick => [pick.category, pick.entry.stand.id])).toEqual([['wall_close', 'w'], ['floor_caster', 'c'], ['tabletop', 't'], ['wall', 'm']]);
    expect(result.picks[0]).toMatchObject({ status: 'candidate', marginKg: 20, oneLiner: '壁際に' });
    // 最安：表示中の価格だけ（古い価格・非対応・判断材料不足・販売終了は含めない）。Yahoo!の価格も対象。
    // スタンドと壁掛け金具で分ける。壁掛け金具 m の価格は古いので最安にならない。
    expect(result.cheapest.stand).toMatchObject({ priceJpy: 15000, shopName: 'サンワダイレクト' });
    expect(result.cheapest.wall).toBeNull();
    expect(recommend(tv, [entries[1]!], id => specs.get(id) ?? null, () => null, now).cheapest.stand).toMatchObject({ priceJpy: 18000, shopName: 'Yahoo!ショッピング' });
    const wall = entry(stand('n', { stand_type: 'wall' }), 'candidate', [offer('n', 3000)]);
    const split = recommend(tv, [...entries, wall], id => specs.get(id) ?? null, () => null, now).cheapest;
    expect([split.stand?.entry.stand.id, split.wall?.entry.stand.id]).toEqual(['x', 'n']);
    expect(categoryOf(stand('x'), specs.get('x')!)).toBeNull();
  });

  it('returns nothing when no product is listed', () => {
    expect(recommend(tv, [], () => null, () => null, now)).toEqual({ picks: [], cheapest: { stand: null, wall: null } });
  });
});

describe('stand-specs.csv reader', () => {
  it('parses quoted fields with commas', () => {
    expect(parseCsv('a,b\n"1,2",x\n"say ""hi""",y\n')).toEqual([['a', 'b'], ['1,2', 'x'], ['say "hi"', 'y']]);
  });

  it('reads the committed data for every stand', () => {
    const stands = loadCatalog(resolve('data')).stands;
    for (const s of stands) expect(standSpec(s.id), s.id).not.toBeNull();
    expect(standSpec('sanwa-100-pl035')?.oneLiner).toBeTruthy();
    expect(() => parseStandSpecs('wrong,header\n')).toThrow('見出し');
  });
});

describe('conclusion carousel items', () => {
  it('merges a product picked for several reasons into one block, keeping the label order', () => {
    const specs = new Map<string, StandSpec>([['w', spec('wall_close', '壁際に')], ['c', spec('floor_caster')], ['m', spec('wall_fixed')]]);
    const entries = [
      entry(stand('w'), 'confirmed', [offer('w', 9000)]),
      entry(stand('c'), 'candidate', [offer('c', 20000)]),
      entry(stand('m', { stand_type: 'wall' }), 'confirmed', [offer('m', 3000)]),
    ];
    const recs = recommend(tv, entries, id => specs.get(id) ?? null, () => null, now);
    const items = conclusionItems(tv, recs, id => specs.get(id)?.oneLiner ?? null);
    expect(items.map(item => [item.entry.stand.id, item.labels.map(label => label.key)])).toEqual([
      ['w', ['wall_close', 'cheapest-stand']],
      ['c', ['floor_caster']],
      ['m', ['wall', 'cheapest-wall']],
    ]);
    expect(items[0]).toMatchObject({ status: 'confirmed', marginKg: 20, oneLiner: '壁際に', cheapest: { priceJpy: 9000, shopName: 'サンワダイレクト' } });
    expect(items[1]).toMatchObject({ status: 'candidate', cheapest: null });
  });

  it('adds a cheapest-only product as its own block', () => {
    const specs = new Map<string, StandSpec>([['w', spec('wall_close')], ['x', spec('floor')]]);
    const recs = recommend(tv, [entry(stand('w'), 'confirmed', [offer('w', 30000)]), entry(stand('x'), 'confirmed', [offer('x', 5000)])], id => specs.get(id) ?? null, () => null, now);
    expect(conclusionItems(tv, recs, () => null).map(item => [item.entry.stand.id, item.labels.map(label => label.text)])).toEqual([
      ['w', ['壁寄せならこれ']],
      ['x', ['最安のスタンド']],
    ]);
  });
});

describe('conclusion carousel rendering', () => {
  it('shows one block per product with price, purchase buttons and PR, but loads no impression pixels', async () => {
    const { experimental_AstroContainer: AstroContainer } = await import('astro/container');
    const { load } = await import('cheerio');
    const { default: ConclusionBlock } = await import('../src/components/ConclusionBlock.astro');
    const ad = { ...offer('w', 9000), affiliate_url: 'https://ck.jp.ap.valuecommerce.com/servlet/referral?vs=1&vp=2', pv_img_url: 'https://ad.jp.ap.valuecommerce.com/servlet/gifbanner?vs=1&vp=2' };
    const specs = new Map<string, StandSpec>([['w', spec('wall_close')]]);
    const recs = recommend(tv, [entry({ ...stand('w'), product_url: 'https://direct.sanwa.co.jp/ItemPage/w' }, 'confirmed', [ad])], id => specs.get(id) ?? null, () => null, now);
    const container = await AstroContainer.create();
    const $ = load(await container.renderToString(ConclusionBlock, { props: { television: tv, name: 'X', recommendations: recs, directIds: null, now } }));
    expect($('.conclusion-card').length).toBe(1);
    expect($('.conclusion-label').map((_, node) => $(node).text()).get()).toEqual(['壁寄せならこれ', '最安のスタンド']);
    expect($('.offer-price').text()).toContain('¥9,000');
    expect($('[data-affiliate-link]').attr('href')).toBe(ad.affiliate_url);
    expect($('[data-affiliate-link]').attr('data-placement')).toBe('conclusion');
    expect($('.pr-label').length).toBe(1);
    expect($('.ad-pixel').length).toBe(0);
    expect($('[data-conclusion-link]').attr('href')).toBe('#stand-w');
  });

  it('renders nothing without recommendations', async () => {
    const { experimental_AstroContainer: AstroContainer } = await import('astro/container');
    const { default: ConclusionBlock } = await import('../src/components/ConclusionBlock.astro');
    const container = await AstroContainer.create();
    const html = await container.renderToString(ConclusionBlock, { props: { television: tv, name: 'X', recommendations: { picks: [], cheapest: { stand: null, wall: null } }, now } });
    expect(html).not.toContain('conclusion-card');
  });
});
