import { describe, expect, it } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { load } from 'cheerio';
import { loadCatalog } from '../src/lib/csv';
import { televisionPath } from '../src/lib/data';
import { COMPACT_LIMIT, compactEntries, isCompactManufacturer } from '../src/lib/compact-model';

const entry = (id: string, status: string) => ({ stand: { id }, compatibility: { status } });

describe('型番ページの絞り込み表示', () => {
  it('試行の対象は Panasonic と SHARP だけ', () => {
    expect(['Panasonic', 'SHARP', 'SONY', 'TVS REGZA', 'LG'].filter(isCompactManufacturer)).toEqual(['Panasonic', 'SHARP']);
  });

  it('結論ブロックの商品 → 確認済み → 残り の順に選び、元の並びで返す', () => {
    const list = [entry('a', 'candidate'), entry('b', 'candidate'), entry('c', 'confirmed'), entry('d', 'candidate')];
    expect(compactEntries(list, new Set(['d']), 3).map(item => item.stand.id)).toEqual(['a', 'c', 'd']);
    expect(compactEntries(list, new Set(['a', 'b', 'd']), 2).map(item => item.stand.id)).toEqual(['a', 'b', 'd']);
    expect(compactEntries(list, new Set(), 10)).toEqual(list);
  });

  // 登録済みの実データ（data/）で、対象メーカーの型番ページを描画する。
  const catalog = loadCatalog('data');
  const tv = catalog.televisions.find(item => item.manufacturer === 'SHARP'
    && catalog.compatibility.filter(row => row.television_id === item.id && row.status !== 'incompatible').length > 30)!;
  const render = async (query = '') => {
    const { default: TelevisionPage } = await import('../src/pages/[manufacturer]/[model].astro');
    const container = await AstroContainer.create();
    const html = await container.renderToString(TelevisionPage, {
      props: { television: tv, catalog, ranking: null, tvOffer: null },
      request: new Request(`https://example.invalid${televisionPath(tv)}${query}`),
    });
    return { html, $: load(html) };
  };

  it('商品を絞り、取付メモを結論ブロックより上に出し、全件表示へのリンクを付ける', async () => {
    const { html, $ } = await render();
    expect($('#stands .product-card').length).toBeLessThanOrEqual(COMPACT_LIMIT);
    expect(html.indexOf('class="mount-memo"')).toBeLessThan(html.indexOf('class="conclusion"'));
    expect($('.mount-memo').length).toBe(1);
    // 並び替え・絞り込みは全件に対して働くものなので、全件表示だけに出す。
    expect($('[data-list-tools]').length).toBe(0);
    expect($('link[rel="canonical"]').length).toBe(1);
    expect($('.list-more a').attr('href')).toContain('?all=1#');
    expect($('.list-more a').attr('rel')).toBe('nofollow');
    // 結論ブロックのリンク先は、絞り込んだ一覧にも必ずある。
    const targets = $('[data-conclusion-link]').map((_, node) => $(node).attr('href')).get();
    expect(targets.length).toBeGreaterThan(0);
    for (const href of targets) expect($(href).length).toBe(1);
  });

  it('?all=1 は全件を出し、インデックスさせない（正規URLも出さない）', async () => {
    const short = await render();
    const { $ } = await render('?all=1');
    expect($('.product-card').length).toBeGreaterThan(short.$('.product-card').length);
    expect($('.product-card').length).toBe(Number($('#tab-stands').attr('data-count')) + Number($('#tab-wall').attr('data-count')));
    expect($('meta[name="robots"]').attr('content')).toBe('noindex, follow');
    expect($('link[rel="canonical"]').length).toBe(0);
    expect($('.list-more').length).toBe(0);
    expect($('[data-list-tools]').length).toBeGreaterThan(0);
  });
});
