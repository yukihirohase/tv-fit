import { describe, expect, it } from 'vitest';
import { compareListItems, emptyListFilter, facetAttributes, listFacets, listOptions, matchesListFilter, readFacets, type ListFacets } from '../src/lib/product-list';
import type { StandSpec } from '../src/lib/stand-specs';

const spec = (values: Partial<StandSpec>): StandSpec => ({
  style: null, heightAdjust: null, minInches: null, maxInches: null, depthMinMm: null, depthMaxMm: null, heightMinMm: null, heightMaxMm: null,
  bracketCenterMinMm: null, bracketCenterMaxMm: null, tilt: null, swivel: null, wallDistanceMm: null, casters: null, shelf: null, oneLiner: null, ...values,
});
const item = (values: Partial<ListFacets>): ListFacets => ({ order: 0, price: null, low: null, high: null, maker: '', types: [], features: [], ...values });

describe('型番ページの一覧：並び替え・絞り込みの値', () => {
  it('スタンドはタイプ・機能・高さ、壁掛け金具は奥行を取る', () => {
    const stand = listFacets({ stand_type: 'floor', manufacturer: 'サンワサプライ' }, spec({ style: 'wall_close', heightAdjust: 'electric', casters: true, shelf: true, heightMinMm: 900, heightMaxMm: 1200 }), 29800, 3);
    expect(stand).toEqual({ order: 3, price: 29800, low: 900, high: 1200, maker: 'サンワサプライ', types: ['wall_close'], features: ['height', 'electric', 'caster', 'shelf'] });
    expect(listFacets({ stand_type: 'floor', manufacturer: 'サンワサプライ' }, spec({ style: 'floor_caster' }), null, 0)).toMatchObject({ types: ['floor_caster'], features: ['caster'] });
    // メーカー確認済みの商品は「メーカー確認済み」で絞り込める。
    expect(listFacets({ stand_type: 'wall', manufacturer: 'サンワサプライ' }, spec({ style: 'wall_tilt', tilt: '上8°・下12°' }), null, 0, true).features).toEqual(['confirmed', 'tilt']);
    const wall = listFacets({ stand_type: 'wall', manufacturer: 'サンワサプライ' }, spec({ style: 'wall_arm', depthMinMm: 60, depthMaxMm: 450, heightMinMm: 400, swivel: '左右各45°' }), 9800, 0);
    expect(wall).toMatchObject({ low: 60, high: 450, types: ['wall_arm'], features: ['swivel'] });
    // 仕様の行が無い商品は、値の分からない商品として扱う。
    expect(listFacets({ stand_type: 'floor', manufacturer: 'サンワサプライ' }, null, null, 1)).toEqual(item({ order: 1, maker: 'サンワサプライ' }));
  });

  it('カードの属性に書いて読み戻せる', () => {
    const facets = item({ order: 2, price: 12800, low: 700, high: 700, maker: 'ハヤミ工産', types: ['low'], features: ['tilt'] });
    const dataset = Object.fromEntries(Object.entries(facetAttributes(facets)).map(([key, value]) => [key.replace(/^data-/, '').replace(/-(\w)/g, (_, c: string) => c.toUpperCase()), value]));
    expect(readFacets(dataset)).toEqual(facets);
    expect(readFacets({ listOrder: '0', listTypes: '', listFeatures: '' })).toEqual(item({}));
  });

  it('選択肢は一覧にあるものだけ、スライダーは値に差があるときだけ', () => {
    const items = [
      item({ price: 12340, low: 800, high: 1200, types: ['wall_close'], features: ['height'] }),
      item({ price: 45670, low: 950, high: 950, types: ['floor_caster'], features: ['confirmed', 'height', 'shelf'] }),
      item({ types: ['wall_close'] }),
    ];
    const options = listOptions(items, 'stand');
    expect(options.types.map(option => `${option.label}:${option.count}`)).toEqual(['壁寄せ:2', 'キャスター付き:1']);
    expect(options.features.map(option => option.value)).toEqual(['confirmed', 'height', 'shelf']);
    expect(options.features[0]!.label).toBe('メーカー確認済み');
    expect(options.price).toEqual({ min: 12000, max: 46000, step: 1000 });
    expect(options.size).toEqual({ min: 800, max: 1200, step: 10 });
    expect(listOptions([item({ price: 1000 })], 'stand').price).toBeNull();
  });
});

describe('型番ページの一覧：メーカー・ブランド', () => {
  const list = [item({ order: 0, maker: 'EQUALS' }), item({ order: 1, maker: 'ハヤミ工産' }), item({ order: 2, maker: 'ハヤミ工産' })];
  it('件数の多い順に並べ、1社だけなら出さない', () => {
    expect(listOptions(list, 'stand').makers).toEqual([{ value: 'ハヤミ工産', label: 'ハヤミ工産', count: 2 }, { value: 'EQUALS', label: 'EQUALS', count: 1 }]);
    expect(listOptions(list.slice(1), 'wall').makers).toEqual([]);
  });
  it('選んだメーカーのどれかに当てはまる商品だけを出す', () => {
    const shown = (makers: string[]) => list.filter(x => matchesListFilter(x, { ...emptyListFilter, makers })).map(x => x.order);
    expect(shown(['ハヤミ工産'])).toEqual([1, 2]);
    expect(shown(['ハヤミ工産', 'EQUALS'])).toEqual([0, 1, 2]);
  });
});

describe('型番ページの一覧：絞り込み', () => {
  const a = item({ order: 0, price: 20000, low: 900, high: 1300, types: ['wall_close'], features: ['height', 'shelf'] });
  const b = item({ order: 1, price: 8000, low: 400, high: 400, types: ['floor_caster'], features: ['height'] });
  const c = item({ order: 2, types: ['wall_close'] });
  const shown = (filter: Partial<typeof emptyListFilter>) => [a, b, c].filter(x => matchesListFilter(x, { ...emptyListFilter, ...filter })).map(x => x.order);

  it('条件なしなら値の分からない商品も出す', () => expect(shown({})).toEqual([0, 1, 2]));
  it('タイプはどれか、機能はすべて', () => {
    expect(shown({ types: ['wall_close', 'floor_caster'] })).toEqual([0, 1, 2]);
    expect(shown({ types: ['floor_caster'] })).toEqual([1]);
    expect(shown({ features: ['height', 'shelf'] })).toEqual([0]);
  });
  it('価格は範囲内、高さは範囲が重なるもの。値の分からない商品は外す', () => {
    expect(shown({ price: [5000, 10000] })).toEqual([1]);
    expect(shown({ size: [1200, 1500] })).toEqual([0]);
    expect(shown({ size: [300, 900] })).toEqual([0, 1]);
  });
});

describe('型番ページの一覧：並び替え', () => {
  const items = [item({ order: 0, price: 30000 }), item({ order: 1 }), item({ order: 2, price: 9000 }), item({ order: 3, price: 30000 })];
  const sorted = (order: 'popular' | 'price-asc' | 'price-desc') => [...items].sort((x, y) => compareListItems(x, y, order)).map(x => x.order);
  it('売れ筋順はサーバーの並び', () => expect(sorted('popular')).toEqual([0, 1, 2, 3]));
  it('価格順は価格の分からない商品を最後に、同じ価格は売れ筋順', () => {
    expect(sorted('price-asc')).toEqual([2, 0, 3, 1]);
    expect(sorted('price-desc')).toEqual([0, 3, 2, 1]);
  });
});
