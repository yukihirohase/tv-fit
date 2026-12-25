/**
 * 型番ページの商品一覧（対応するスタンド／壁掛け金具）の並び替え・絞り込み。
 * サーバー側で商品カードに data-list-* 属性として値を書き、ブラウザ側（src/scripts/product-list.ts）が同じ関数で絞り込む。
 * 値は data/stand-specs.csv の公式仕様と、カードに表示している価格（displayOffer）。分からない値は null。
 */
import type { Stand } from './data';
import type { StandSpec } from './stand-specs';
import { allStandStyles } from './categories';
import { finderFeatures } from './stand-finder';

export type ListKind = 'stand' | 'wall';

export const listSortOrders = ['popular', 'price-asc', 'price-desc'] as const;
export type ListSortOrder = typeof listSortOrders[number];
export const listSortLabels: Record<ListSortOrder, string> = { popular: '売れ筋順', 'price-asc': '価格の安い順', 'price-desc': '価格の高い順' };
export const isListSortOrder = (value: string): value is ListSortOrder => (listSortOrders as readonly string[]).includes(value);

/** 一覧の1商品の絞り込み・並び替えに使う値。order はサーバーで並べた順（売れ筋順）。 */
export interface ListFacets {
  order: number;
  price: number | null;
  /** スタンドは本体の高さ、壁掛け金具は壁からの奥行（mm）。 */
  low: number | null;
  high: number | null;
  /** 商品のメーカー・ブランド（サンワサプライ・ハヤミ工産・EQUALS など）。 */
  maker: string;
  types: string[];
  features: string[];
}

export interface ListOption { value: string; label: string; count: number }
export interface ListRange { min: number; max: number; step: number }

/** タイプ（どれかに当てはまる）。設置タイプの呼び名と並びは src/lib/categories.ts。 */
const typeOptions: Record<ListKind, readonly { value: string; label: string }[]> = {
  stand: allStandStyles.filter(style => style.category !== 'wall').map(style => ({ value: style.id, label: style.label })),
  wall: allStandStyles.filter(style => style.category === 'wall').map(style => ({ value: style.id, label: style.label })),
};

/**
 * 機能（すべてに当てはまる）。呼び名は「条件で選ぶ」一覧（src/lib/stand-finder.ts）と同じ。公式仕様に記載があるものだけを「あり」とする。
 * 型番ページでは、このテレビとの適合をメーカー等が個別に確認した商品だけに絞る「メーカー確認済み」も選べる。
 */
const confirmedOption = { value: 'confirmed', label: 'メーカー確認済み' };
const featureOptions: Record<ListKind, readonly { value: string; label: string }[]> = {
  stand: [confirmedOption, ...finderFeatures.filter(feature => (feature.categories as readonly string[]).includes('floor')).map(({ value, label }) => ({ value, label }))],
  wall: [confirmedOption, ...finderFeatures.filter(feature => (feature.categories as readonly string[]).includes('wall')).map(({ value, label }) => ({ value, label }))],
};

export const sizeLabels: Record<ListKind, string> = { stand: '高さ', wall: '壁からの奥行' };

export function listKind(stand: Pick<Stand, 'stand_type'>): ListKind {
  return stand.stand_type === 'wall' ? 'wall' : 'stand';
}

export function listFacets(stand: Pick<Stand, 'stand_type' | 'manufacturer'>, spec: StandSpec | null, price: number | null, order: number, confirmed = false): ListFacets {
  const kind = listKind(stand);
  const types: string[] = spec?.style ? [spec.style] : [];
  const features: string[] = confirmed ? ['confirmed'] : [];
  if (kind === 'stand') {
    if (spec?.heightAdjust) features.push('height');
    if (spec?.heightAdjust === 'electric') features.push('electric');
    if (spec?.style === 'floor_caster' || spec?.casters === true) features.push('caster');
    if (spec?.shelf === true) features.push('shelf');
  }
  if (spec?.tilt) features.push('tilt');
  if (spec?.swivel) features.push('swivel');
  const [low, high] = kind === 'stand' ? [spec?.heightMinMm ?? null, spec?.heightMaxMm ?? null] : [spec?.depthMinMm ?? null, spec?.depthMaxMm ?? null];
  return { order, price, low: low ?? high, high: high ?? low, maker: stand.manufacturer, types, features };
}

/** 商品カードに書く属性。 */
export function facetAttributes(facets: ListFacets): Record<string, string> {
  const attributes: Record<string, string> = { 'data-list-order': String(facets.order), 'data-list-maker': facets.maker, 'data-list-types': facets.types.join(' '), 'data-list-features': facets.features.join(' ') };
  if (facets.price !== null) attributes['data-list-price'] = String(facets.price);
  if (facets.low !== null) attributes['data-list-low'] = String(facets.low);
  if (facets.high !== null) attributes['data-list-high'] = String(facets.high);
  return attributes;
}

/** facetAttributes の逆。ブラウザ側で element.dataset を渡す。 */
export function readFacets(dataset: Record<string, string | undefined>): ListFacets {
  const number = (value: string | undefined) => (value !== undefined && value !== '' && Number.isFinite(Number(value)) ? Number(value) : null);
  const words = (value: string | undefined) => (value ?? '').split(' ').filter(Boolean);
  return { order: number(dataset.listOrder) ?? 0, price: number(dataset.listPrice), low: number(dataset.listLow), high: number(dataset.listHigh), maker: dataset.listMaker ?? '', types: words(dataset.listTypes), features: words(dataset.listFeatures) };
}

const rangeOf = (values: number[], step: number): ListRange | null => {
  if (values.length < 2) return null;
  const min = Math.floor(Math.min(...values) / step) * step;
  const max = Math.ceil(Math.max(...values) / step) * step;
  return min < max ? { min, max, step } : null;
};

/** 一覧にある商品から、出す選択肢とスライダーの範囲を作る。2件以上で差があるときだけ出す。 */
export function listOptions(items: readonly ListFacets[], kind: ListKind): { makers: ListOption[]; types: ListOption[]; features: ListOption[]; price: ListRange | null; size: ListRange | null } {
  const count = (key: 'types' | 'features', options: readonly { value: string; label: string }[]) => options
    .map(option => ({ ...option, count: items.filter(item => item[key].includes(option.value)).length }))
    .filter(option => option.count > 0);
  const types = count('types', typeOptions[kind]);
  const features = count('features', featureOptions[kind]);
  const makerCounts = new Map<string, number>();
  for (const { maker } of items) if (maker) makerCounts.set(maker, (makerCounts.get(maker) ?? 0) + 1);
  // 件数の多い順。1社だけなら選んでも変わらないので出さない。
  const makers = [...makerCounts].map(([maker, n]) => ({ value: maker, label: maker, count: n }))
    .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label, 'ja'));
  return {
    makers: makers.length >= 2 ? makers : [],
    // 全商品が同じタイプ・同じ機能なら選んでも変わらないので出さない。
    types: types.length >= 2 || types.some(option => option.count < items.length) ? types : [],
    features: features.filter(option => option.count < items.length),
    price: rangeOf(items.flatMap(item => (item.price === null ? [] : [item.price])), 1000),
    size: rangeOf(items.flatMap(item => [item.low, item.high].filter((value): value is number => value !== null)), 10),
  };
}

/** 絞り込みの条件。price・size が null なら制限しない（値の分からない商品も出す）。 */
export interface ListFilter {
  price: [number, number] | null;
  size: [number, number] | null;
  makers: readonly string[];
  types: readonly string[];
  features: readonly string[];
}

export const emptyListFilter: ListFilter = { price: null, size: null, makers: [], types: [], features: [] };

export function matchesListFilter(item: ListFacets, filter: ListFilter): boolean {
  if (filter.makers.length && !filter.makers.includes(item.maker)) return false;
  if (filter.types.length && !filter.types.some(type => item.types.includes(type))) return false;
  if (!filter.features.every(feature => item.features.includes(feature))) return false;
  if (filter.price && (item.price === null || item.price < filter.price[0] || item.price > filter.price[1])) return false;
  // 高さ・奥行は範囲を持つ商品があるので、選んだ範囲と重なれば出す。
  if (filter.size && (item.low === null || item.high === null || item.high < filter.size[0] || item.low > filter.size[1])) return false;
  return true;
}

/** 並び替え。価格順では価格の分からない商品を最後に置き、同じ価格はサーバーの順（売れ筋順）のまま。 */
export function compareListItems(a: ListFacets, b: ListFacets, order: ListSortOrder): number {
  if (order !== 'popular') {
    if (a.price === null || b.price === null) {
      if (a.price !== b.price) return a.price === null ? 1 : -1;
    } else if (a.price !== b.price) return order === 'price-asc' ? a.price - b.price : b.price - a.price;
  }
  return a.order - b.order;
}
