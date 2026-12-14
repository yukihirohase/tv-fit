import { describe, expect, it } from 'vitest';
import {
  activeFilterCount, compareFinderItems, emptyFinderFilter, filterFromParams, filterToParams, finderAttributes, finderFacets, finderOptions,
  matchesFinder, readFinderFacets, type FinderFacets, type FinderFilter,
} from '../src/lib/stand-finder';
import type { Stand } from '../src/lib/data';
import type { StandSpec } from '../src/lib/stand-specs';
import { allStandStyles, standCategories, standStyles, styleLabels } from '../src/lib/categories';
import { useGroups } from '../src/lib/stand-pages';

const spec = (values: Partial<StandSpec>): StandSpec => ({
  style: null, heightAdjust: null, minInches: null, maxInches: null, depthMinMm: null, depthMaxMm: null, heightMinMm: null, heightMaxMm: null,
  bracketCenterMinMm: null, bracketCenterMaxMm: null, tilt: null, swivel: null, wallDistanceMm: null, casters: null, shelf: null, oneLiner: null, ...values,
});
const stand = (values: Partial<Stand>): Stand => ({
  id: 's', manufacturer: 'サンワサプライ', sku: 'S', stand_type: 'floor', max_weight_kg: 40, vesa_patterns: [{ width: 400, height: 400 }],
  source_url: 'https://www.sanwa.co.jp/', product_url: null, ...values,
});
const item = (values: Partial<FinderFacets>): FinderFacets => ({
  order: 0, fits: 0, price: null, category: 'floor', style: null, maker: 'A', minInches: null, maxInches: null, capacity: 40, vesa: [], features: [], ...values,
});
const filter = (values: Partial<FinderFilter>): FinderFilter => ({ ...emptyFinderFilter, ...values });

describe('カテゴリ階層', () => {
  it('大分類ごとに設置タイプがあり、ID・URL は重ならない', () => {
    expect(standCategories.map(category => category.id)).toEqual(['floor', 'tabletop', 'wall']);
    expect(new Set(allStandStyles.map(style => style.id)).size).toBe(allStandStyles.length);
    expect(new Set(allStandStyles.map(style => style.slug)).size).toBe(allStandStyles.length);
    expect(standStyles.wall).toEqual(['wall_fixed', 'wall_tilt', 'wall_arm']);
    expect(styleLabels.floor_caster).toBe('キャスター付き');
    // 用途別ページは設置タイプと1対1。
    expect(useGroups.map(group => group.style)).toEqual(allStandStyles.map(style => style.id));
  });
});

describe('条件で選ぶ：商品の値', () => {
  it('公式仕様にある機能だけを取り、カードの属性に書いて読み戻せる', () => {
    const facets = finderFacets(
      stand({ vesa_patterns: [{ width: 200, height: 200 }, { width: 400, height: 400 }] }),
      spec({ style: 'wall_close', heightAdjust: 'electric', casters: true, shelf: true, minInches: 32, maxInches: 65 }),
      { price: 29800, fits: 120, order: 3 },
    );
    expect(facets).toEqual(item({
      order: 3, fits: 120, price: 29800, style: 'wall_close', maker: 'サンワサプライ', minInches: 32, maxInches: 65,
      vesa: ['200x200', '400x400'], features: ['height', 'electric', 'caster', 'shelf'],
    }));
    const dataset = Object.fromEntries(Object.entries(finderAttributes(facets)).map(([key, value]) => [key.replace(/^data-/, '').replace(/-(\w)/g, (_, c: string) => c.toUpperCase()), value]));
    expect(readFinderFacets(dataset)).toEqual(facets);
    // 壁掛け金具にキャスター・高さ調整は付けない。
    expect(finderFacets(stand({ stand_type: 'wall' }), spec({ style: 'wall_arm', casters: true, swivel: '左右各45°' }), { price: null, fits: 0, order: 0 }).features).toEqual(['swivel']);
  });
});

describe('条件で選ぶ：絞り込み', () => {
  const a = item({ order: 0, category: 'floor', style: 'wall_close', minInches: 32, maxInches: 65, capacity: 40, price: 20000, features: ['height'], vesa: ['400x400'], maker: 'A' });
  const b = item({ order: 1, category: 'wall', style: 'wall_tilt', maxInches: 85, capacity: 60, price: 8000, features: ['tilt'], vesa: ['600x400'], maker: 'B' });
  const c = item({ order: 2, category: 'floor', style: 'floor_caster', capacity: 25 });
  const shown = (values: Partial<FinderFilter>) => [a, b, c].filter(x => matchesFinder(x, filter(values))).map(x => x.order);

  it('条件なしなら全部', () => expect(shown({})).toEqual([0, 1, 2]));
  it('置き方とタイプ', () => {
    expect(shown({ category: 'floor' })).toEqual([0, 2]);
    expect(shown({ styles: ['wall_tilt', 'floor_caster'] })).toEqual([1, 2]);
  });
  it('画面サイズは対応サイズの範囲内。下限が無ければ上限だけ、対応サイズが分からなければ外す', () => {
    expect(shown({ inches: 75 })).toEqual([1]);
    expect(shown({ inches: 24 })).toEqual([1]);
    expect(shown({ inches: 55 })).toEqual([0, 1]);
  });
  it('重さは耐荷重以下、予算は価格の分かる商品だけ', () => {
    expect(shown({ weight: 30 })).toEqual([0, 1]);
    expect(shown({ priceMax: 10000 })).toEqual([1]);
  });
  it('機能はすべて、メーカーはどれか、VESA は対応VESAに含むもの', () => {
    expect(shown({ features: ['height', 'tilt'] })).toEqual([]);
    expect(shown({ features: ['tilt'] })).toEqual([1]);
    expect(shown({ makers: ['A'] })).toEqual([0, 2]);
    expect(shown({ vesa: '600x400' })).toEqual([1]);
  });
});

describe('条件で選ぶ：並び替え・URL・選択肢', () => {
  it('売れ筋はサーバーの順、対応テレビは多い順、価格は分からないものを最後', () => {
    const items = [item({ order: 0, fits: 5, price: 30000 }), item({ order: 1, fits: 50 }), item({ order: 2, fits: 50, price: 9000 })];
    const sorted = (order: Parameters<typeof compareFinderItems>[2]) => [...items].sort((x, y) => compareFinderItems(x, y, order)).map(x => x.order);
    expect(sorted('popular')).toEqual([0, 1, 2]);
    expect(sorted('fits')).toEqual([1, 2, 0]);
    expect(sorted('price-asc')).toEqual([2, 0, 1]);
    expect(sorted('price-desc')).toEqual([0, 2, 1]);
  });

  it('条件を URL に書いて読み戻せる。知らない値は捨てる', () => {
    const value = filter({ category: 'wall', styles: ['wall_tilt'], inches: 55, weight: 20, features: ['tilt'], priceMax: 20000, makers: ['サンワサプライ'], vesa: '400x400' });
    const params = filterToParams(value, 'price-asc');
    expect(params.toString()).toBe('place=wall&type=wall_tilt&inch=55&kg=20&feature=tilt&price=20000&maker=%E3%82%B5%E3%83%B3%E3%83%AF%E3%82%B5%E3%83%97%E3%83%A9%E3%82%A4&vesa=400x400&sort=price-asc');
    expect(filterFromParams(params)).toEqual({ filter: value, sort: 'price-asc' });
    expect(filterFromParams(new URLSearchParams('place=roof&type=x&inch=abc&feature=fly&vesa=1&sort=random'))).toEqual({ filter: emptyFinderFilter, sort: 'popular' });
    expect(activeFilterCount(value)).toBe(7);
  });

  it('選択肢は一覧にあるものだけ。全商品に当てはまる機能は出さない', () => {
    const options = finderOptions([
      item({ category: 'floor', style: 'wall_close', features: ['height', 'shelf'], vesa: ['400x400', '200x200'], price: 15000, maxInches: 65, capacity: 40 }),
      item({ category: 'wall', style: 'wall_tilt', features: ['tilt', 'shelf'], vesa: ['600x400'], maker: 'B', maxInches: 85, capacity: 60 }),
    ]);
    expect(options.categories.map(option => `${option.label}:${option.count}`)).toEqual(['床に置く:1', '壁に掛ける:1']);
    expect(options.styles.map(option => option.value)).toEqual(['wall_close', 'wall_tilt']);
    expect(options.features.map(option => option.value)).toEqual(['height', 'tilt']);
    expect(options.vesa.map(option => option.label)).toEqual(['200×200', '400×400', '600×400']);
    expect(options.prices).toEqual([20000, 30000, 50000, 100000]);
    expect(options.weights.at(-1)).toBe(60);
    expect(options.maxInches).toBe(85);
  });
});
