import { loadCatalog } from '../src/lib/csv';
import { describe, expect, it } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { load } from 'cheerio';
import Search from '../src/components/Search.astro';
import StatusBadge from '../src/components/StatusBadge.astro';
import Breadcrumbs from '../src/components/Breadcrumbs.astro';
import { televisionPath } from '../src/lib/data';

const fixtures = loadCatalog('fixtures/catalog', { allowFixtures: true });

describe('rendered accessible components', () => {
  it('renders empty production data honestly and supplies a no-JavaScript route', async () => {
    const container = await AstroContainer.create();
    const $ = load(await container.renderToString(Search, { props: { items: [] } }));
    expect($('[data-search-status]').text()).toContain('登録されていません');
    expect($('[data-search-catalog]').text()).toBe('[]');
    expect($('form[role="search"]').length).toBe(1);
    expect($('label[for="tv-model"]').text()).toBe('テレビの型番');
    expect($('noscript').html()).toContain('/#manufacturers');
    expect($('input[data-search-model]').attr('maxlength')).toBe('100');
  });

  it('escapes hostile official-model text without changing the search JSON value', async () => {
    const container = await AstroContainer.create();
    const hostile = '</script><img src=x onerror="alert(1)"><script>';
    const tv = fixtures.televisions[0]!;
    const items = [{ ...tv, model: hostile, url: televisionPath(tv) }];
    const html = await container.renderToString(Search, { props: { items, manufacturers: [hostile] } });
    const $ = load(html);
    expect($('img').length).toBe(0);
    expect($('[onerror]').length).toBe(0);
    expect($('option').last().text()).toBe(hostile);
    expect(JSON.parse($('[data-search-catalog]').text())[0].model).toBe(hostile);
    expect($('[data-search-catalog]').text()).not.toContain('</script>');
  });

  it('gives all four compatibility statuses distinct text and class names', async () => {
    const container = await AstroContainer.create();
    const labels = {
      confirmed: '個別適合確認済み', candidate: '仕様上適合',
      incompatible: '非対応', unknown: '判断材料不足',
    } as const;
    for (const [status, label] of Object.entries(labels)) {
      const $ = load(await container.renderToString(StatusBadge, { props: { status } }));
      expect($(`.status-${status}`).length).toBe(1);
      expect($('.status-badge').text()).toContain(label);
    }
  });

  it('marks the current breadcrumb accessibly and escapes its text', async () => {
    const container = await AstroContainer.create();
    const hostile = '<img src=x onerror=alert(1)>';
    const $ = load(await container.renderToString(Breadcrumbs, {
      props: { items: [{ name: '架空メーカー', path: '/#manufacturers' }, { name: hostile }] },
    }));
    expect($('nav[aria-label="パンくずリスト"]').length).toBe(1);
    expect($('[aria-current="page"]').text()).toBe(hostile);
    expect($('img').length).toBe(0);
    expect($('a').first().attr('href')).toBe('/');
  });
});

// Fictional data is injected only into the component renderer, never the production build.
describe('rendered product cards', () => {
  it('never treats absent compatibility as confirmed, even when weight and VESA match', async () => {
    const { default: ProductCard } = await import('../src/components/ProductCard.astro');
    const container = await AstroContainer.create();
    const $ = load(await container.renderToString(ProductCard, {
      props: { television: fixtures.televisions[0]!, stand: fixtures.stands[0]!, compatibility: null },
    }));
    expect($('.status-unknown').length).toBe(1);
    expect($('.status-confirmed').length).toBe(0);
    expect($('.candidate-warning').text()).toContain('不足');
    expect($('[data-compatibility-view]').attr('data-status')).toBe('unknown');
  });

  it('explains a candidate from the television specs, fit text and official source', async () => {
    const { default: ProductCard } = await import('../src/components/ProductCard.astro');
    const container = await AstroContainer.create();
    const compatibility = fixtures.compatibility.find(item => item.status === 'candidate')!;
    const stand = fixtures.stands.find(item => item.id === compatibility.stand_id)!;
    const television = fixtures.televisions[0]!;
    const notes = '<img src=x onerror=alert(1)> 仕様上の候補（メーカーによる個別の適合確認ではありません）。';
    const $ = load(await container.renderToString(ProductCard, {
      props: { television, stand, compatibility: { ...compatibility, notes } },
    }));
    expect($('.status-candidate').length).toBe(1);
    expect($('.candidate-warning').length).toBe(0);
    const paragraphs = $('.product-notes').map((_, node) => $(node).text()).get();
    expect(paragraphs[0]).toBe(`VESA ${television.vesa_width_mm}×${television.vesa_height_mm}mm、本体質量 ${television.weight_kg}kg、${television.screen_inches}型`);
    expect(paragraphs[1]).toContain('いずれも適合条件を満たしています');
    expect(paragraphs[1]).toContain('スペーサー');
    expect(paragraphs.at(-1)).toContain('出典');
    expect($('.product-notes a').attr('href')).toBe(television.source_url);
    expect($('.product-notes').text()).not.toContain('onerror');
    expect($('img').length).toBe(0);
    expect($('time').attr('datetime')).toBe(compatibility.checked_at);
    expect($('[data-affiliate-link]').attr('data-status')).toBe('candidate');
  });

});

describe('rendered television detail page', () => {
  it('renders sourced fictional records into separated status sections without indexing them', async () => {
    const { default: TelevisionPage } = await import('../src/pages/[manufacturer]/[model].astro');
    const container = await AstroContainer.create();
    const television = fixtures.televisions[0]!;
    const $ = load(await container.renderToString(TelevisionPage, {
      props: { television, catalog: fixtures },
      request: new Request(`https://example.invalid${televisionPath(television)}`),
    }));
    expect($('h1').text()).toBe(television.model);
    expect($('title').text()).toContain(television.model);
    expect($('meta[name="robots"]').attr('content')).toBe('noindex, follow');
    // 確認済みと仕様上の候補は同じ一覧に、確認済みを先に並べる。非対応・判断材料不足は出さない。
    expect($('#stands .product-card').map((_, node) => $(node).attr('data-status')).get()).toEqual(['confirmed', 'candidate']);
    expect($('#stands .fit-count').text()).toContain('確認済み 1件・仕様上適合 1件');
    // 要点・よくある質問（本文と FAQPage が同じ文面）・OGP。
    expect($('.detail-summary').text()).toContain(`${television.manufacturer} ${television.model}は`);
    const faqQuestions = $('#faq dt').map((_, node) => $(node).text()).get();
    expect(faqQuestions.length).toBeGreaterThan(0);
    const graph = JSON.parse($('script[type="application/ld+json"]').text()) as { '@graph': Record<string, unknown>[] };
    const faqPage = graph['@graph'].find(node => node['@type'] === 'FAQPage') as { mainEntity: { name: string }[] };
    expect(faqPage.mainEntity.map(item => item.name)).toEqual(faqQuestions);
    expect(graph['@graph'].some(node => node['@type'] === 'Organization')).toBe(true);
    expect($('meta[property="og:image"]').attr('content')).toMatch(/^https:\/\//);
    expect($('#wall .product-candidate').length).toBe(1);
    expect($('.product-incompatible, .product-unknown').length).toBe(0);
    expect($('.other-products').length).toBe(0);
    // 比較表は常には出さない：カードの「比較する」で2件以上選んでボタンを押したときにダイアログで出す（JS が動くときだけ）。
    expect($('.compare-table').closest('dialog').length).toBe($('.compare-table').length);
    expect($('[data-compare-col]').filter((_, node) => node.attribs.hidden === undefined).length).toBe(0);
    expect($('.compare-check').filter((_, node) => node.attribs.hidden === undefined).length).toBe(0);
    // スタンドは2件なので比較できる。列は商品カードと同じ商品で、商品名はカードへのページ内リンク。壁掛け金具は1件なので比較も並び替えも出さない。
    const standCards = $('#stands .product-card').map((_, node) => $(node).attr('id')).get();
    expect($('#stands [data-compare-check]').map((_, node) => `stand-${$(node).attr('value')}`).get()).toEqual(standCards);
    expect($('#stands .compare-table thead th a').map((_, node) => $(node).attr('href')?.slice(1)).get()).toEqual(standCards);
    expect($('#wall .compare-table').length).toBe(0);
    // 画像は商品カードと同じものを、商品名の上に出す（フィクスチャには販売情報が無いので画像も無い）。
    expect($('.compare-image').length).toBe($('#stands .product-image').length);
    // 並び替え・絞り込み：JS が動くときだけ出す。カードには売れ筋順の番号を書く。
    expect($('#stands [data-list-tools]').attr('hidden')).toBeDefined();
    expect($('#stands [data-list-sort] option').map((_, node) => $(node).text()).get()).toEqual(['売れ筋順', '価格の安い順', '価格の高い順']);
    expect($('#stands .product-card').map((_, node) => $(node).attr('data-list-order')).get()).toEqual(['0', '1']);
    expect($('#wall [data-list-tools]').length).toBe(0);
    // 結論ブロックのリンク先は、どれもページ内にある商品カード。
    for (const href of $('[data-conclusion-link]').map((_, node) => $(node).attr('href')).get()) expect($(href).hasClass('product-card')).toBe(true);
    expect($('.detail-toc a').map((_, node) => $(node).attr('href')).get()).toEqual(['#stands', '#wall']);
    // タブ化用の印：タブと一覧の対応、壁掛け金具のハッシュ、件数。凡例は両方の一覧に共通で1つだけ。
    expect($('[data-product-tabs] a[data-tab]').map((_, node) => `${$(node).attr('data-tab')}:${$(node).attr('data-count')}`).get()).toEqual(['stands:2', 'wall:1']);
    expect($('#tab-wall').attr('data-hash')).toBe('mounts');
    expect($('[data-tab-panel]').map((_, node) => node.attribs.id).get()).toEqual(['stands', 'wall']);
    expect($('.fit-legend').length).toBe(1);
    // 発売日を含む4項目が仕様欄に並ぶ
    expect($('.tv-specifications > div').length).toBe(4);
    expect($('.tv-specifications').text()).toContain('200 × 200');
    expect($('.detail-meta').text()).toContain('2026-01-01');
    expect($('.installation-notes').text()).toContain('ネジ');
    expect($('.installation-notes').text()).toContain('下地');
    expect($('.advertising-notice').text()).toContain('広告');
    $('script[type="application/ld+json"]').each((_, node) => {
      const json = JSON.parse($(node).text());
      expect(JSON.stringify(json)).not.toContain('aggregateRating');
      expect(JSON.stringify(json)).not.toContain('price');
    });
  });

  it('shows unknown specifications and compatibility honestly for a thin television record', async () => {
    const { default: TelevisionPage } = await import('../src/pages/[manufacturer]/[model].astro');
    const container = await AstroContainer.create();
    const television = fixtures.televisions.find(item => item.id === 'fixture-tv-thin')!;
    const $ = load(await container.renderToString(TelevisionPage, {
      props: { television, catalog: fixtures },
      request: new Request(`https://example.invalid${televisionPath(television)}`),
    }));
    expect($('meta[name="robots"]').attr('content')).toBe('noindex, follow');
    expect($('.tv-specifications').text()).toContain('未確認');
    expect($('#stands .empty-state').text()).toContain('登録されていません');
    expect($('#wall .empty-state').text()).toContain('登録されていません');
    expect($('.product-card').length).toBe(0);
    expect($('.detail-meta').text()).toContain('未確認');
  });
});

describe('比較表（選んだ商品だけをダイアログで出す）', () => {
  it('商品名の上に、商品カードと同じ商品画像を出す（画像が無い商品は出さない）', async () => {
    const { default: CompareTable } = await import('../src/components/CompareTable.astro');
    const container = await AstroContainer.create();
    const television = fixtures.televisions[0]!;
    const [first, second] = fixtures.stands.filter(stand => stand.stand_type !== 'wall');
    const at = new Date().toISOString();
    const offer = { stand_id: first!.id, shop: 'yahoo_sanwa', url: 'https://example.invalid/item', price_jpy: 12800, availability: 'in_stock' as const, image_url: 'https://img.example.invalid/a.jpg', mpn: null, checked_at: at, last_success_at: at, missing_count: 0, error_count: 0, last_error: null, affiliate_url: null, pv_img_url: null };
    const entries = [
      { stand: first!, compatibility: null, offer, offers: [offer] },
      { stand: second!, compatibility: null, offer: null, offers: [] },
    ];
    const $ = load(await container.renderToString(CompareTable, { props: { television, entries, kind: 'stand', now: new Date() } }));
    const heads = $('thead th[data-compare-col]');
    expect(heads.length).toBe(2);
    expect(heads.eq(0).children().first().is('.compare-image')).toBe(true);
    expect(heads.eq(0).find('.compare-image img').attr('src')).toBe('https://img.example.invalid/a.jpg');
    expect(heads.eq(0).find('.compare-image img').attr('alt')).toBe(`${first!.manufacturer} ${first!.sku}`);
    expect(heads.eq(1).find('.compare-image').length).toBe(0);
  });
});
