/**
 * 仕様データ（data/stand-specs.csv・data/tv-details.csv）の列と、決まった値の一覧。
 * ファイル読み込みをしないので、検証（src/lib/specs.ts）と表示（src/lib/stand-specs.ts）の両方から使える。
 */

export const standSpecColumns = [
  'stand_id', 'sku', 'style', 'height_adjust', 'min_inches', 'max_inches',
  'width_mm', 'depth_min_mm', 'depth_max_mm', 'height_min_mm', 'height_max_mm', 'size_text',
  'bracket_center_min_mm', 'bracket_center_max_mm', 'product_weight_kg', 'tilt', 'swivel',
  'wall_distance_mm', 'casters', 'shelf', 'one_liner', 'spec_note', 'spec_source_url', 'spec_checked_at',
] as const;

export const tvDetailColumns = [
  'television_id', 'model', 'width_mm', 'height_mm', 'depth_mm', 'height_with_stand_mm', 'depth_with_stand_mm',
  'stand_width_mm', 'tabletop_min_width_mm', 'tabletop_min_depth_mm',
  'vesa_center_from_bottom_mm', 'back_shape', 'screw', 'detail_note', 'source_url', 'checked_at',
] as const;

// 設置タイプ（style）と大分類の定義は src/lib/categories.ts に1か所でまとめている。
export { standStyles, styleLabels, type StandStyle } from './categories';
export const heightAdjustments = ['electric', 'manual', 'steps'] as const;
export type HeightAdjust = typeof heightAdjustments[number];
export const heightAdjustLabels: Record<HeightAdjust, string> = { electric: '電動昇降', manual: '手動昇降', steps: '段階調整' };
export const backShapes = ['flat', 'lower_bulge', 'center_bulge', 'upper_bulge'] as const;

export const ONE_LINER_MAX = 40;
