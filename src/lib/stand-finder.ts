/**
 * スタンド・壁掛け金具の「条件で選ぶ」一覧（/stands/・用途別ページ）の絞り込みと並び替え。
 *
 * 利用者が自分のテレビと部屋について知っていることから選べる項目にする：
 *   置き方（床・テレビ台・壁）→ 設置タイプ、テレビの画面サイズ、テレビの重さ、ほしい機能、予算、メーカー、VESA。
 *
 * サーバーが商品カードに data-finder-* 属性で値を書き、ブラウザ側（src/scripts/stand-finder.ts）が同じ関数で絞り込む。
 * 値は stands.csv（CMS）と data/stand-specs.csv の公式仕様、カードに表示している価格。分からない値は null で、
 * その条件を選んだときは外す（推測で「対応」にしない）。
 */
import type { Stand } from './data';
import type { StandSpec } from './stand-specs';
import { allStandStyles, standCategories, type StandCategoryId } from './categories';

export const finderSortOrders = ['popular', 'fits', 'price-asc', 'price-desc'] as const;
export type FinderSortOrder = typeof finderSortOrders[number];
export const finderSortLabels: Record<FinderSortOrder, string> = { popular: '売れ筋順', fits: '対応テレビの多い順', 'price-asc': '価格の安い順', 'price-desc': '価格の高い順' };
export const isFinderSortOrder = (value: string): value is FinderSortOrder => (finderSortOrders as readonly string[]).includes(value);

/** ほしい機能（すべてに当てはまる）。公式仕様に記載があるものだけを「あり」とする。 */
export const finderFeatures = [
  { value: 'height', label: '高さを変えられる', categories: ['floor', 'tabletop'] },
  { value: 'electric', label: '電動で昇降', categories: ['floor', 'tabletop'] },
  { value: 'caster', label: 'キャスターで動かせる', categories: ['floor'] },
  { value: 'shelf', label: '棚板付き', categories: ['floor', 'tabletop'] },
  { value: 'tilt', label: '上下に角度を変えられる', categories: ['floor', 'tabletop', 'wall'] },
  { value: 'swivel', label: '左右に向きを変えられる', categories: ['floor', 'tabletop', 'wall'] },
] as const satisfies readonly { value: string; label: string; categories: readonly StandCategoryId[] }[];

/** 予算（この金額以下）。 */
export const finderPriceCaps = [10000, 20000, 30000, 50000, 100000] as const;
/** テレビの重さ（耐荷重がこの値以上の商品）。 */
export const finderWeights = [10, 15, 20, 25, 30, 40, 50, 60, 80] as const;

export interface FinderFacets {
  /** サーバーで並べた順（売れ筋順）。 */
  order: number;
  fits: number;
  price: number | null;
  category: StandCategoryId;
  style: string | null;
  maker: string;
  minInches: number | null;
  maxInches: number | null;
  capacity: number;
  vesa: string[];
  features: string[];
}

export function finderFacets(stand: Stand, spec: StandSpec | null, options: { price: number | null; fits: number; order: number }): FinderFacets {
  const features: string[] = [];
  if (stand.stand_type !== 'wall') {
    if (spec?.heightAdjust) features.push('height');
    if (spec?.heightAdjust === 'electric') features.push('electric');
    if (spec?.style === 'floor_caster' || spec?.casters === true) features.push('caster');
    if (spec?.shelf === true) features.push('shelf');
  }
  if (spec?.tilt) features.push('tilt');
  if (spec?.swivel) features.push('swivel');
  return {
    order: options.order, fits: options.fits, price: options.price,
    category: stand.stand_type, style: spec?.style ?? null, maker: stand.manufacturer,
    minInches: spec?.minInches ?? null, maxInches: spec?.maxInches ?? null,
    capacity: stand.max_weight_kg,
    vesa: stand.vesa_patterns.map(pattern => `${pattern.width}x${pattern.height}`),
    features,
  };
}

/* ---------- カードの属性 ---------- */

export function finderAttributes(facets: FinderFacets): Record<string, string> {
  const attributes: Record<string, string> = {
    'data-finder-order': String(facets.order),
    'data-finder-fits': String(facets.fits),
    'data-finder-category': facets.category,
    'data-finder-maker': facets.maker,
    'data-finder-capacity': String(facets.capacity),
    'data-finder-vesa': facets.vesa.join(' '),
    'data-finder-features': facets.features.join(' '),
  };
  if (facets.style) attributes['data-finder-style'] = facets.style;
  if (facets.price !== null) attributes['data-finder-price'] = String(facets.price);
  if (facets.minInches !== null) attributes['data-finder-min-inches'] = String(facets.minInches);
  if (facets.maxInches !== null) attributes['data-finder-max-inches'] = String(facets.maxInches);
  return attributes;
}

/** finderAttributes の逆。ブラウザ側で element.dataset を渡す。 */
export function readFinderFacets(dataset: Record<string, string | undefined>): FinderFacets {
  const number = (value: string | undefined) => (value !== undefined && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null);
  const words = (value: string | undefined) => (value ?? '').split(' ').filter(Boolean);
  const category = standCategories.some(item => item.id === dataset.finderCategory) ? dataset.finderCategory as StandCategoryId : 'floor';
  return {
    order: number(dataset.finderOrder) ?? 0, fits: number(dataset.finderFits) ?? 0, price: number(dataset.finderPrice),
    category, style: dataset.finderStyle ?? null, maker: dataset.finderMaker ?? '',
    minInches: number(dataset.finderMinInches), maxInches: number(dataset.finderMaxInches),
    capacity: number(dataset.finderCapacity) ?? 0, vesa: words(dataset.finderVesa), features: words(dataset.finderFeatures),
  };
}

/* ---------- 条件 ---------- */

export interface FinderFilter {
  category: StandCategoryId | null;
  styles: readonly string[];
  inches: number | null;
  weight: number | null;
  features: readonly string[];
  priceMax: number | null;
  makers: readonly string[];
  vesa: string | null;
}
export const emptyFinderFilter: FinderFilter = { category: null, styles: [], inches: null, weight: null, features: [], priceMax: null, makers: [], vesa: null };

export function matchesFinder(item: FinderFacets, filter: FinderFilter): boolean {
  if (filter.category && item.category !== filter.category) return false;
  if (filter.styles.length && !(item.style && filter.styles.includes(item.style))) return false;
  // 画面サイズ：メーカーの対応サイズに入る商品だけ。下限が公表されていない商品は上限だけで判断する。
  if (filter.inches !== null && (item.maxInches === null || filter.inches > item.maxInches || (item.minInches !== null && filter.inches < item.minInches))) return false;
  if (filter.weight !== null && item.capacity < filter.weight) return false;
  if (!filter.features.every(feature => item.features.includes(feature))) return false;
  if (filter.priceMax !== null && (item.price === null || item.price > filter.priceMax)) return false;
  if (filter.makers.length && !filter.makers.includes(item.maker)) return false;
  if (filter.vesa && !item.vesa.includes(filter.vesa)) return false;
  return true;
}

/** 並び替え。価格順では価格の分からない商品を最後に置く。同じ値はサーバーの順（売れ筋順）のまま。 */
export function compareFinderItems(a: FinderFacets, b: FinderFacets, order: FinderSortOrder): number {
  if (order === 'fits' && a.fits !== b.fits) return b.fits - a.fits;
  if (order === 'price-asc' || order === 'price-desc') {
    if (a.price === null || b.price === null) {
      if (a.price !== b.price) return a.price === null ? 1 : -1;
    } else if (a.price !== b.price) return order === 'price-asc' ? a.price - b.price : b.price - a.price;
  }
  return a.order - b.order;
}

/* ---------- URL（条件を残す・共有する） ---------- */

const list = (value: string | null) => (value ? value.split(',').filter(Boolean) : []);
const int = (value: string | null) => (value && /^\d+$/u.test(value) ? Number(value) : null);

export function filterFromParams(params: URLSearchParams): { filter: FinderFilter; sort: FinderSortOrder } {
  const category = params.get('place');
  const sort = params.get('sort') ?? '';
  const vesa = params.get('vesa');
  return {
    filter: {
      category: standCategories.some(item => item.id === category) ? category as StandCategoryId : null,
      styles: list(params.get('type')).filter(style => allStandStyles.some(item => item.id === style)),
      inches: int(params.get('inch')),
      weight: int(params.get('kg')),
      features: list(params.get('feature')).filter(feature => finderFeatures.some(item => item.value === feature)),
      priceMax: int(params.get('price')),
      makers: list(params.get('maker')),
      vesa: vesa && /^\d+x\d+$/u.test(vesa) ? vesa : null,
    },
    sort: isFinderSortOrder(sort) ? sort : 'popular',
  };
}

export function filterToParams(filter: FinderFilter, sort: FinderSortOrder): URLSearchParams {
  const params = new URLSearchParams();
  if (filter.category) params.set('place', filter.category);
  if (filter.styles.length) params.set('type', filter.styles.join(','));
  if (filter.inches !== null) params.set('inch', String(filter.inches));
  if (filter.weight !== null) params.set('kg', String(filter.weight));
  if (filter.features.length) params.set('feature', filter.features.join(','));
  if (filter.priceMax !== null) params.set('price', String(filter.priceMax));
  if (filter.makers.length) params.set('maker', filter.makers.join(','));
  if (filter.vesa) params.set('vesa', filter.vesa);
  if (sort !== 'popular') params.set('sort', sort);
  return params;
}

/** 選んでいる条件の数（ボタンに出す）。置き方は大分類の切り替えなので数えない。 */
export function activeFilterCount(filter: FinderFilter): number {
  return filter.styles.length + filter.features.length + filter.makers.length
    + [filter.inches, filter.weight, filter.priceMax, filter.vesa].filter(value => value !== null).length;
}

/* ---------- 選択肢 ---------- */

export interface FinderOption {
  value: string; label: string; count: number;
  /** 設置タイプの大分類。 */
  category?: StandCategoryId;
  /** 機能が当てはまる大分類（空白区切り）。 */
  categories?: string;
}

/** 一覧にある商品から、出す選択肢を作る（0件の選択肢は出さない）。 */
export function finderOptions(items: readonly FinderFacets[]) {
  const count = (test: (item: FinderFacets) => boolean) => items.filter(test).length;
  const categories = standCategories
    .map(category => ({ value: category.id, label: category.placement, count: count(item => item.category === category.id) }))
    .filter(option => option.count > 0);
  const styles: FinderOption[] = allStandStyles
    .map(style => ({ value: style.id, label: style.label, count: count(item => item.style === style.id), category: style.category }))
    .filter(option => option.count > 0);
  const features: FinderOption[] = finderFeatures
    .map(feature => ({ value: feature.value, label: feature.label, count: count(item => item.features.includes(feature.value)), categories: feature.categories.join(' ') }))
    // 全商品に当てはまる機能は、選んでも一覧が変わらないので出さない。
    .filter(option => option.count > 0 && option.count < items.length);
  const makers = [...new Set(items.map(item => item.maker))]
    .map(maker => ({ value: maker, label: maker, count: count(item => item.maker === maker) }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ja'));
  const vesa = [...new Set(items.flatMap(item => item.vesa))]
    .map(value => ({ value, label: value.replace('x', '×'), count: count(item => item.vesa.includes(value)) }))
    .sort((a, b) => {
      const [aw, ah] = a.value.split('x').map(Number) as [number, number];
      const [bw, bh] = b.value.split('x').map(Number) as [number, number];
      return aw - bw || ah - bh;
    });
  const hasPrice = items.some(item => item.price !== null);
  const maxInches = Math.max(0, ...items.flatMap(item => item.maxInches ?? []));
  const maxCapacity = Math.max(0, ...items.map(item => item.capacity));
  return {
    categories, styles, features, makers, vesa,
    prices: hasPrice ? finderPriceCaps.filter(cap => items.some(item => item.price !== null && item.price <= cap)) : [],
    weights: finderWeights.filter(weight => weight <= maxCapacity),
    maxInches,
  };
}
