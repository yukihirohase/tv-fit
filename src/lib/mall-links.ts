import standCodesCsv from '../../data/stand-codes.csv?raw';
import { shopPagesFor } from './shop-links';

/**
 * スタンドごとの、Amazon・楽天市場・Yahoo!ショッピングの商品ページURL（data/shop-links.csv の item_type=stand）と
 * JAN コード（data/stand-codes.csv）。
 * 登録が無いモールのボタンは、商品カードに出さない（Yahoo!は商品検索APIで出品が取れたときだけ出す）。
 * JAN コードは、公式ストアの無い商品を Yahoo!ショッピングで探すときに使う（在庫ありで最安の出品）。
 */
export const standCodeColumns = ['stand_id', 'sku', 'jan'] as const;

export interface MallPages { amazon: string | null; rakuten: string | null; yahoo: string | null }
export interface StandCode { stand_id: string; sku: string; jan: string }

/** 13桁で、末尾のチェックディジットが合う JAN（EAN-13）コード。 */
export function isJan(value: string): boolean {
  if (!/^\d{13}$/u.test(value)) return false;
  const digits = [...value].map(Number);
  const sum = digits.slice(0, 12).reduce((total, digit, index) => total + digit * (index % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === digits[12];
}

/** data/stand-codes.csv を読んで検証する。 */
export function parseStandCodes(text: string): StandCode[] {
  const lines = text.replace(/^﻿/u, '').split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  const header = lines.shift()?.split(',');
  if (!header || header.join(',') !== standCodeColumns.join(',')) throw new Error(`stand-codes.csv: ヘッダーは ${standCodeColumns.join(',')}`);
  const seen = new Set<string>();
  return lines.map((line, index) => {
    const cells = line.split(',').map(cell => cell.trim());
    if (cells.length !== standCodeColumns.length) throw new Error(`stand-codes.csv ${index + 2}行目: 列の数が違います`);
    const [stand_id = '', sku = '', jan = ''] = cells;
    if (!/^[a-z0-9-]+$/u.test(stand_id) || !sku) throw new Error(`stand-codes.csv ${index + 2}行目: stand_id・sku が不正です`);
    if (seen.has(stand_id)) throw new Error(`stand-codes.csv ${index + 2}行目: ${stand_id} が重複しています`);
    seen.add(stand_id);
    if (!isJan(jan)) throw new Error(`stand-codes.csv ${index + 2}行目: JAN コードが不正です（${jan}）`);
    return { stand_id, sku, jan };
  });
}

const jans = new Map(parseStandCodes(standCodesCsv).map(row => [row.stand_id, row.jan]));

/** そのスタンドの各モールの商品ページ。どのモールも登録が無ければ null。 */
export function mallPagesFor(standId: string): MallPages | null {
  const pages = shopPagesFor('stand', standId);
  if (!pages.amazon && !pages.rakuten && !pages.yahoo) return null;
  return { amazon: pages.amazon ?? null, rakuten: pages.rakuten ?? null, yahoo: pages.yahoo ?? null };
}

/** そのスタンドの JAN コード。登録が無ければ null。 */
export function janFor(standId: string): string | null {
  return jans.get(standId) ?? null;
}
