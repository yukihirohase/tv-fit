import tvDetailsCsv from '../../data/tv-details.csv?raw';
import { parseCsv } from './stand-specs';
import { tvDetailColumns } from './spec-fields';

/**
 * テレビの寸法・取付情報（data/tv-details.csv）。型番ページの「取付メモ」に使う。
 * 値の検証は npm run validate:data（src/lib/specs.ts）。
 */
export interface TvDetail {
  widthMm: number | null;
  heightMm: number | null;
  depthMm: number | null;
  heightWithStandMm: number | null;
  depthWithStandMm: number | null;
  standWidthMm: number | null;
  tabletopMinWidthMm: number | null;
  tabletopMinDepthMm: number | null;
  vesaCenterFromBottomMm: number | null;
  backShape: 'flat' | 'lower_bulge' | 'center_bulge' | 'upper_bulge' | null;
  screw: string | null;
  /** 寸法図を目視で読み取った値を含む（detail_note に「目視」とある）。 */
  visual: boolean;
  sourceUrl: string | null;
  checkedAt: string | null;
}

const number = (value: string | undefined): number | null => (value && /^\d+(\.\d+)?$/u.test(value) ? Number(value) : null);
const text = (value: string | undefined): string | null => (value && value.trim() ? value.trim() : null);

export function parseTvDetails(csv: string): Map<string, TvDetail> {
  const [header, ...rows] = parseCsv(csv);
  if (!header || header.join(',') !== tvDetailColumns.join(',')) throw new Error(`tv-details.csv: 見出しは ${tvDetailColumns.join(',')}`);
  const details = new Map<string, TvDetail>();
  for (const cells of rows) {
    const row = Object.fromEntries(tvDetailColumns.map((column, index) => [column, cells[index] ?? ''])) as Record<typeof tvDetailColumns[number], string>;
    details.set(row.television_id, {
      widthMm: number(row.width_mm), heightMm: number(row.height_mm), depthMm: number(row.depth_mm),
      heightWithStandMm: number(row.height_with_stand_mm), depthWithStandMm: number(row.depth_with_stand_mm),
      standWidthMm: number(row.stand_width_mm),
      tabletopMinWidthMm: number(row.tabletop_min_width_mm), tabletopMinDepthMm: number(row.tabletop_min_depth_mm),
      vesaCenterFromBottomMm: number(row.vesa_center_from_bottom_mm),
      backShape: (text(row.back_shape) as TvDetail['backShape']),
      screw: text(row.screw),
      visual: /目視/u.test(row.detail_note),
      sourceUrl: text(row.source_url), checkedAt: text(row.checked_at),
    });
  }
  return details;
}

const details = parseTvDetails(tvDetailsCsv);

export function tvDetail(televisionId: string, table: ReadonlyMap<string, TvDetail> = details): TvDetail | null {
  return table.get(televisionId) ?? null;
}
