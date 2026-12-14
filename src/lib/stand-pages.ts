/**
 * スタンド・壁掛け金具の商品ページ（/stands/{id}/）と、まとめページ
 * （/stands/・画面サイズ別 /stands/size/{slug}/・用途別 /stands/type/{slug}/）の組み立て。
 * 表示する件数・型番はすべて登録済みの適合情報から数える。架空の値や推測の件数は作らない。
 */
import { isIndexableTelevisionWith, manufacturerSlug, type Stand, type Television } from './data';
import { styleLabels, type StandStyle } from './spec-fields';
import { standSpec as defaultStandSpec, type StandSpec } from './stand-specs';
import { standSalesRank as defaultSalesRank } from './stand-sales-rank';
import type { CompatibilitySummary } from './compatibility-summary';
import type { StandCounts, StandFit, StandSummary } from './stand-compatibility';

export const STANDS_PATH = '/stands/';
export const standPath = (stand: Pick<Stand, 'id'>): string => `/stands/${encodeURIComponent(stand.id)}/`;
export const standName = (stand: Pick<Stand, 'manufacturer' | 'sku'>): string => `${stand.manufacturer} ${stand.sku}`;
export const standTypeLabels: Record<Stand['stand_type'], string> = { floor: 'テレビスタンド', tabletop: '卓上テレビスタンド', wall: '壁掛け金具' };

/* ---------- 画面サイズ別 ---------- */

/** 画面サイズの区分。表示名は区分に入っている登録済みテレビの実際のサイズから作る（sizeBandLabel）。 */
export interface SizeBand { slug: string; min: number; max: number }
export const sizeBands: readonly SizeBand[] = [
  { slug: '32', min: 0, max: 36 },
  { slug: '43', min: 37, max: 45 },
  { slug: '50', min: 46, max: 52 },
  { slug: '55', min: 53, max: 60 },
  { slug: '65', min: 61, max: 70 },
  { slug: '75', min: 71, max: 80 },
  { slug: '85', min: 81, max: 90 },
  { slug: '100', min: 91, max: 300 },
];
export const sizePath = (band: Pick<SizeBand, 'slug'>): string => `/stands/size/${band.slug}/`;
export const sizeBandOf = (inches: number | null): SizeBand | null =>
  inches === null ? null : sizeBands.find(band => inches >= band.min && inches <= band.max) ?? null;
export const televisionsInBand = (band: SizeBand, televisions: readonly Television[]): Television[] =>
  televisions.filter(tv => tv.screen_inches !== null && sizeBandOf(tv.screen_inches) === band);

/** 例：55型、40〜43型。区分に登録済みのテレビが無ければ区分の範囲で表す。 */
export function sizeBandLabel(band: SizeBand, televisions: readonly Television[]): string {
  const sizes = [...new Set(televisionsInBand(band, televisions).map(tv => tv.screen_inches as number))].sort((a, b) => a - b);
  const [low, high] = sizes.length ? [sizes[0]!, sizes.at(-1)!] : [band.min || null, band.max];
  if (low === null) return `${high}型以下`;
  return low === high ? `${low}型` : `${low}〜${high}型`;
}

/** 画面サイズ別のまとめは、インデックス対象の型番が1つ以上あるときだけインデックスする（型番ページと同じ条件）。 */
export function isIndexableSizeBand(band: SizeBand, televisions: readonly Television[], summary: CompatibilitySummary): boolean {
  return televisionsInBand(band, televisions).some(tv => isIndexableTelevisionWith(tv, summary.get(tv.id)?.hasEvidence ?? false));
}

/* ---------- 用途別（設置タイプ） ---------- */

export interface UseGroup { slug: string; style: StandStyle; title: string; lead: string }
/** 用途別のまとめ。説明は設置タイプの一般的な特徴だけを書く（個別商品の性能は各商品の仕様で示す）。 */
export const useGroups: readonly UseGroup[] = [
  { slug: 'wall-close', style: 'wall_close', title: '壁寄せテレビスタンド', lead: '壁の近くにテレビを寄せて置ける床置きのスタンドです。壁に穴をあけずに、壁掛けに近い見た目にできます。' },
  { slug: 'caster', style: 'floor_caster', title: 'キャスター付きテレビスタンド', lead: '移動できるキャスター付きのスタンドです。部屋の模様替えや、会議室・店舗などでの移動に向きます。' },
  { slug: 'low', style: 'low', title: 'ロータイプのテレビスタンド', lead: '画面の位置が低めになる床置きのスタンドです。ソファや床に座って見る部屋に向きます。' },
  { slug: 'floor', style: 'floor', title: '据え置きテレビスタンド', lead: 'キャスターを持たない、据え置き型の床置きスタンドです。' },
  { slug: 'tabletop', style: 'tabletop', title: '卓上テレビスタンド', lead: 'テレビ台や机の上に置き、純正スタンドの代わりに使うスタンドです。' },
  { slug: 'wall-fixed', style: 'wall_fixed', title: '角度固定の壁掛け金具', lead: '画面の角度を変えない薄型の壁掛け金具です。壁との隙間を小さくできます。' },
  { slug: 'wall-tilt', style: 'wall_tilt', title: '角度調整できる壁掛け金具', lead: '画面の上下の角度を調整できる壁掛け金具です。高い位置に掛けるときの見やすさや、映り込みの調整に向きます。' },
  { slug: 'wall-arm', style: 'wall_arm', title: 'アーム式の壁掛け金具', lead: 'アームで画面を壁から引き出し、左右に向きを変えられる壁掛け金具です。' },
];
export const usePath = (group: Pick<UseGroup, 'slug'>): string => `/stands/type/${group.slug}/`;
export const useGroupOf = (style: StandStyle | null | undefined): UseGroup | null => useGroups.find(group => group.style === style) ?? null;
export { styleLabels };

/** 用途別のまとめは、対応テレビのある商品が2件以上あるときだけインデックスする（1件だけなら商品ページと重なるため）。 */
export const MIN_INDEXABLE_PRODUCTS = 2;

/* ---------- 一覧の並び・件数 ---------- */

export const fitTotal = (counts: StandCounts | undefined): number => (counts?.confirmed ?? 0) + (counts?.candidate ?? 0);
export const hasFits = (counts: StandCounts | undefined): boolean => fitTotal(counts) > 0;

export interface StandListItem { stand: Stand; counts: StandCounts; spec: StandSpec | null }

/**
 * 一覧に出す商品：対応テレビが1台以上ある商品だけ。並びは対応テレビの多い順 → 売れ筋順 → 型番順。
 */
export function standList(stands: readonly Stand[], summary: StandSummary, options: {
  filter?: (stand: Stand, spec: StandSpec | null) => boolean;
  spec?: (id: string) => StandSpec | null;
  salesRank?: (sku: string) => number | null;
} = {}): StandListItem[] {
  const spec = options.spec ?? ((id: string) => defaultStandSpec(id));
  const rank = options.salesRank ?? ((sku: string) => defaultSalesRank(sku));
  return stands
    .map(stand => ({ stand, counts: summary.get(stand.id), spec: spec(stand.id) }))
    .filter((item): item is StandListItem => hasFits(item.counts) && (options.filter?.(item.stand, item.spec) ?? true))
    .sort((a, b) => fitTotal(b.counts) - fitTotal(a.counts)
      || (rank(a.stand.sku) ?? Infinity) - (rank(b.stand.sku) ?? Infinity)
      || a.stand.sku.localeCompare(b.stand.sku, 'ja', { numeric: true }));
}

/** 商品ページの対応テレビ一覧：テレビのメーカーごと、画面サイズ順 → 型番順。 */
export interface FitGroup { manufacturer: string; slug: string; items: { television: Television; fit: StandFit }[] }
export function groupFitsByManufacturer(fits: readonly StandFit[], televisions: readonly Television[]): FitGroup[] {
  const byId = new Map(televisions.map(tv => [tv.id, tv]));
  const groups = new Map<string, FitGroup>();
  for (const fit of fits) {
    const television = byId.get(fit.television_id);
    if (!television) continue;
    const slug = manufacturerSlug(television.manufacturer);
    const group = groups.get(slug) ?? { manufacturer: television.manufacturer, slug, items: [] };
    group.items.push({ television, fit });
    groups.set(slug, group);
  }
  for (const group of groups.values()) {
    group.items.sort((a, b) => (a.television.screen_inches ?? 0) - (b.television.screen_inches ?? 0)
      || a.television.model.localeCompare(b.television.model, 'ja', { numeric: true }));
  }
  return [...groups.values()].sort((a, b) => b.items.length - a.items.length || a.manufacturer.localeCompare(b.manufacturer, 'ja'));
}

/** 対応テレビの画面サイズの範囲（例：43〜85型）。 */
export function fitSizeRange(items: readonly { television: Television }[]): string | null {
  const sizes = items.flatMap(item => item.television.screen_inches ?? []);
  if (!sizes.length) return null;
  const low = Math.min(...sizes);
  const high = Math.max(...sizes);
  return low === high ? `${low}型` : `${low}〜${high}型`;
}

/* ---------- title・meta description ---------- */

export function standTitle(stand: Stand, total: number): string {
  return total > 0
    ? `${standName(stand)} 対応テレビ一覧（${total}機種）｜TV FIT`
    : `${standName(stand)} 対応テレビ一覧｜TV FIT`;
}

export function standDescription(stand: Stand, counts: { confirmed: number; candidate: number }, sizeRange: string | null, manufacturers: readonly string[]): string {
  const name = standName(stand);
  const kind = standTypeLabels[stand.stand_type];
  const vesa = stand.vesa_patterns.map(p => `${p.width}×${p.height}`).join('・');
  if (counts.confirmed + counts.candidate === 0) {
    return `${name}（${kind}、耐荷重${stand.max_weight_kg}kg、VESA ${vesa}mm）に対応するテレビは確認中です。`;
  }
  const makers = manufacturers.slice(0, 4).join('・') + (manufacturers.length > 4 ? 'など' : '');
  return `${name}（${kind}、耐荷重${stand.max_weight_kg}kg）に対応するテレビ${counts.confirmed + counts.candidate}機種`
    + `${sizeRange ? `（${sizeRange}` : '（'}${makers ? `、${makers}` : ''}）。`
    + `メーカー確認済み${counts.confirmed}機種・仕様上適合${counts.candidate}機種を区別し、出典と確認日を掲載しています。`;
}

export function sizeTitle(label: string): string {
  return `${label}テレビに対応するテレビスタンド・壁掛け金具｜TV FIT`;
}
export function sizeDescription(label: string, televisionCount: number, standCount: number, wallCount: number): string {
  return `${label}のテレビ${televisionCount}機種に対応する、テレビスタンド${standCount}件・壁掛け金具${wallCount}件を、`
    + '対応する機種の多い順に掲載。メーカー確認済みと仕様上適合を区別し、型番ごとの適合情報へ進めます。';
}

export function useTitle(group: UseGroup): string {
  return `${group.title}の対応テレビ・選び方｜TV FIT`;
}
export function useDescription(group: UseGroup, productCount: number, televisionCount: number): string {
  return `${group.title}${productCount}件を、対応するテレビの機種数（のべ${televisionCount}機種）・耐荷重・対応サイズで比較。`
    + '商品ごとに対応テレビの一覧と適合の根拠を確認できます。';
}

export const standsIndexTitle = 'テレビスタンド・壁掛け金具から対応テレビを探す｜TV FIT';
export function standsIndexDescription(productCount: number): string {
  return `テレビスタンド・壁掛け金具${productCount}件の対応テレビ一覧。画面サイズ別・用途別（壁寄せ・キャスター付き・卓上・壁掛け）に、`
    + '対応する機種の多い商品から探せます。';
}
