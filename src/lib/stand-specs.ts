import standSpecsCsv from '../../data/stand-specs.csv?raw';
import { heightAdjustments, standSpecColumns, type HeightAdjust, type StandStyle } from './spec-fields';

/**
 * スタンド・壁掛け金具の仕様（data/stand-specs.csv）。型番ページの結論ブロック・比較表・一行コメントに使う。
 * 値の検証は npm run validate:data（src/lib/specs.ts）。ここでは表示に使う形にするだけ。
 */
export interface StandSpec {
  style: StandStyle | null;
  heightAdjust: HeightAdjust | null;
  minInches: number | null;
  maxInches: number | null;
  depthMinMm: number | null;
  depthMaxMm: number | null;
  heightMinMm: number | null;
  heightMaxMm: number | null;
  bracketCenterMinMm: number | null;
  bracketCenterMaxMm: number | null;
  tilt: string | null;
  swivel: string | null;
  wallDistanceMm: number | null;
  casters: boolean | null;
  shelf: boolean | null;
  oneLiner: string | null;
}

/** RFC 4180 の CSV（引用符・引用符内のカンマ・改行に対応）。 */
export function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  const input = text.replace(/^﻿/u, '');
  for (let i = 0; i < input.length; i += 1) {
    const char = input[i]!;
    if (quoted) {
      if (char === '"' && input[i + 1] === '"') { field += '"'; i += 1; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"') quoted = true;
    else if (char === ',') { row.push(field); field = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && input[i + 1] === '\n') i += 1;
      row.push(field); field = '';
      if (row.some(cell => cell !== '')) rows.push(row);
      row = [];
    } else field += char;
  }
  row.push(field);
  if (row.some(cell => cell !== '')) rows.push(row);
  return rows;
}

const number = (value: string | undefined): number | null => (value && /^\d+(\.\d+)?$/u.test(value) ? Number(value) : null);
const flag = (value: string | undefined): boolean | null => (value === '1' ? true : value === '0' ? false : null);
const text = (value: string | undefined): string | null => (value && value.trim() ? value.trim() : null);

export function parseStandSpecs(csv: string): Map<string, StandSpec> {
  const [header, ...rows] = parseCsv(csv);
  if (!header || header.join(',') !== standSpecColumns.join(',')) throw new Error(`stand-specs.csv: 見出しは ${standSpecColumns.join(',')}`);
  const specs = new Map<string, StandSpec>();
  for (const cells of rows) {
    const row = Object.fromEntries(standSpecColumns.map((column, index) => [column, cells[index] ?? ''])) as Record<typeof standSpecColumns[number], string>;
    specs.set(row.stand_id, {
      style: (text(row.style) as StandStyle | null),
      heightAdjust: (heightAdjustments as readonly string[]).includes(row.height_adjust) ? row.height_adjust as HeightAdjust : null,
      minInches: number(row.min_inches), maxInches: number(row.max_inches),
      depthMinMm: number(row.depth_min_mm), depthMaxMm: number(row.depth_max_mm),
      heightMinMm: number(row.height_min_mm), heightMaxMm: number(row.height_max_mm),
      bracketCenterMinMm: number(row.bracket_center_min_mm), bracketCenterMaxMm: number(row.bracket_center_max_mm),
      tilt: text(row.tilt), swivel: text(row.swivel),
      wallDistanceMm: number(row.wall_distance_mm),
      casters: flag(row.casters), shelf: flag(row.shelf),
      oneLiner: text(row.one_liner),
    });
  }
  return specs;
}

const specs = parseStandSpecs(standSpecsCsv);

/** スタンドIDの仕様。行が無ければ null。 */
export function standSpec(standId: string, table: ReadonlyMap<string, StandSpec> = specs): StandSpec | null {
  return table.get(standId) ?? null;
}
