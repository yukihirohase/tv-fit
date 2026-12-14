/**
 * スタンド・壁掛け金具のカテゴリ階層（大分類 → 設置タイプ）。呼び名・並び順・用途別ページの URL・説明文はここだけで決める。
 *
 * - 大分類 = stands.csv（CMS）の stand_type：床置きのテレビスタンド／卓上スタンド／壁掛け金具。
 * - 設置タイプ = data/stand-specs.csv の style。大分類ごとに使える値が決まっている。
 *
 * ファイル読み込みをしないので、検証・サーバー・ブラウザのどこからでも使える。
 */

export const standCategoryIds = ['floor', 'tabletop', 'wall'] as const;
export type StandCategoryId = typeof standCategoryIds[number];

export const standStyleIds = ['wall_close', 'floor_caster', 'low', 'floor', 'tabletop', 'wall_fixed', 'wall_tilt', 'wall_arm'] as const;
export type StandStyle = typeof standStyleIds[number];

export interface StandStyleInfo {
  id: StandStyle;
  /** 一覧の短い呼び名（例：壁寄せ）。 */
  label: string;
  /** 用途別ページの URL（/stands/type/{slug}/）。 */
  slug: string;
  /** 用途別ページの見出し。 */
  title: string;
  /** 用途別ページの説明。設置タイプの一般的な特徴だけを書く（個別商品の性能は各商品の仕様で示す）。 */
  lead: string;
}

export interface StandCategory {
  id: StandCategoryId;
  /** 商品の種類としての呼び名（例：テレビスタンド）。 */
  label: string;
  /** 絞り込みの「置き方」の呼び名。 */
  placement: string;
  /** 設置タイプ。並び順は用途別ページ・絞り込みの表示順。 */
  styles: readonly StandStyleInfo[];
}

export const standCategories: readonly StandCategory[] = [
  {
    id: 'floor', label: 'テレビスタンド', placement: '床に置く', styles: [
      { id: 'wall_close', label: '壁寄せ', slug: 'wall-close', title: '壁寄せテレビスタンド', lead: '壁の近くにテレビを寄せて置ける床置きのスタンドです。壁に穴をあけずに、壁掛けに近い見た目にできます。' },
      { id: 'floor_caster', label: 'キャスター付き', slug: 'caster', title: 'キャスター付きテレビスタンド', lead: '移動できるキャスター付きのスタンドです。部屋の模様替えや、会議室・店舗などでの移動に向きます。' },
      { id: 'low', label: 'ロータイプ', slug: 'low', title: 'ロータイプのテレビスタンド', lead: '画面の位置が低めになる床置きのスタンドです。ソファや床に座って見る部屋に向きます。' },
      { id: 'floor', label: '据え置き', slug: 'floor', title: '据え置きテレビスタンド', lead: 'キャスターを持たない、据え置き型の床置きスタンドです。' },
    ],
  },
  {
    id: 'tabletop', label: '卓上テレビスタンド', placement: 'テレビ台・机に置く', styles: [
      { id: 'tabletop', label: '卓上', slug: 'tabletop', title: '卓上テレビスタンド', lead: 'テレビ台や机の上に置き、純正スタンドの代わりに使うスタンドです。' },
    ],
  },
  {
    id: 'wall', label: '壁掛け金具', placement: '壁に掛ける', styles: [
      { id: 'wall_fixed', label: '角度固定', slug: 'wall-fixed', title: '角度固定の壁掛け金具', lead: '画面の角度を変えない薄型の壁掛け金具です。壁との隙間を小さくできます。' },
      { id: 'wall_tilt', label: '角度調整', slug: 'wall-tilt', title: '角度調整できる壁掛け金具', lead: '画面の上下の角度を調整できる壁掛け金具です。高い位置に掛けるときの見やすさや、映り込みの調整に向きます。' },
      { id: 'wall_arm', label: 'アーム', slug: 'wall-arm', title: 'アーム式の壁掛け金具', lead: 'アームで画面を壁から引き出し、左右に向きを変えられる壁掛け金具です。' },
    ],
  },
];

export const allStandStyles: readonly (StandStyleInfo & { category: StandCategoryId })[] =
  standCategories.flatMap(category => category.styles.map(style => ({ ...style, category: category.id })));

export const standCategory = (id: StandCategoryId): StandCategory => standCategories.find(category => category.id === id)!;
export const standStyleInfo = (id: StandStyle | null | undefined): (StandStyleInfo & { category: StandCategoryId }) | null =>
  allStandStyles.find(style => style.id === id) ?? null;
export const isStandStyle = (value: string): value is StandStyle => (standStyleIds as readonly string[]).includes(value);

/** 大分類ごとに使える設置タイプ（stand-specs.csv の検証に使う）。 */
export const standStyles = Object.fromEntries(standCategories.map(category => [category.id, category.styles.map(style => style.id)])) as unknown as Record<StandCategoryId, readonly StandStyle[]>;
export const styleLabels = Object.fromEntries(allStandStyles.map(style => [style.id, style.label])) as Record<StandStyle, string>;
export const standTypeLabels = Object.fromEntries(standCategories.map(category => [category.id, category.label])) as Record<StandCategoryId, string>;
