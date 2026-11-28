/**
 * 仕様データ（data/stand-specs.csv・data/tv-details.csv）の列と、決まった値の一覧。
 * ファイル読み込みをしないので、検証（src/lib/specs.ts）と表示（src/lib/stand-specs.ts）の両方から使える。
 */
import type { Stand } from './data';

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

export type StandStyle = 'wall_close' | 'floor_caster' | 'floor' | 'low' | 'tabletop' | 'wall_fixed' | 'wall_tilt' | 'wall_arm';

/** 設置タイプ。stand_type ごとに使える値が決まっている。 */
export const standStyles: Record<Stand['stand_type'], readonly StandStyle[]> = {
  floor: ['wall_close', 'floor_caster', 'floor', 'low'],
  tabletop: ['tabletop'],
  wall: ['wall_fixed', 'wall_tilt', 'wall_arm'],
};
export const styleLabels: Record<StandStyle, string> = {
  wall_close: '壁寄せ', floor_caster: 'キャスター付き', floor: '据え置き', low: 'ロータイプ', tabletop: '卓上',
  wall_fixed: '角度固定', wall_tilt: '角度調整', wall_arm: 'アーム',
};
export const heightAdjustments = ['electric', 'manual', 'steps'] as const;
export type HeightAdjust = typeof heightAdjustments[number];
export const heightAdjustLabels: Record<HeightAdjust, string> = { electric: '電動昇降', manual: '手動昇降', steps: '段階調整' };
export const backShapes = ['flat', 'lower_bulge', 'center_bulge', 'upper_bulge'] as const;

export const ONE_LINER_MAX = 40;
