import mallLinksCsv from '../../data/mall-links.csv?raw';

/**
 * スタンドごとの、Amazon・楽天市場・Yahoo!ショッピングの商品ページURLと JAN コード（data/mall-links.csv）。
 * 登録が無いモールのボタンは、商品カードに出さない（Yahoo!は商品検索APIで出品が取れたときだけ出す）。
 * 価格・在庫は持たない（Yahoo!ショッピングは商品検索APIで別に確認する）。
 * JAN コードは、公式ストアの無い商品を Yahoo!ショッピングで探すときに使う（在庫ありで最安の出品）。
 */
export const mallLinkColumns = ['stand_id', 'sku', 'amazon_url', 'rakuten_url', 'yahoo_url', 'jan'] as const;

export interface MallPages { amazon: string | null; rakuten: string | null; yahoo: string | null }
export interface MallLinkRow extends MallPages { stand_id: string; sku: string; jan: string | null }

/** モールごとに許すURLの形。誤ったURLやアフィリエイト以外への転送を入れないため。 */
const patterns: Record<keyof MallPages, RegExp> = {
  amazon: /^https:\/\/www\.amazon\.co\.jp\/dp\/[A-Z0-9]{10}\/$/u,
  rakuten: /^https:\/\/item\.rakuten\.co\.jp\/[a-z0-9_-]+\/[a-z0-9_-]+\/$/u,
  yahoo: /^https:\/\/store\.shopping\.yahoo\.co\.jp\/[a-z0-9_-]+\/[a-z0-9_-]+\.html$/u,
};

/** 13桁で、末尾のチェックディジットが合う JAN（EAN-13）コード。 */
export function isJan(value: string): boolean {
  if (!/^\d{13}$/u.test(value)) return false;
  const digits = [...value].map(Number);
  const sum = digits.slice(0, 12).reduce((total, digit, index) => total + digit * (index % 2 ? 3 : 1), 0);
  return (10 - (sum % 10)) % 10 === digits[12];
}

/** CSV を読んで検証する。URL にカンマ・引用符は使わない前提の単純な形式。 */
export function parseMallLinks(text: string): MallLinkRow[] {
  const lines = text.replace(/^﻿/u, '').split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  const header = lines.shift()?.split(',');
  if (!header || header.join(',') !== mallLinkColumns.join(',')) throw new Error(`mall-links.csv: ヘッダーは ${mallLinkColumns.join(',')}`);
  const seen = new Set<string>();
  return lines.map((line, index) => {
    const cells = line.split(',').map(cell => cell.trim());
    if (cells.length !== mallLinkColumns.length) throw new Error(`mall-links.csv ${index + 2}行目: 列の数が違います`);
    const [stand_id = '', sku = '', amazon = '', rakuten = '', yahoo = '', jan = ''] = cells;
    if (!/^[a-z0-9-]+$/u.test(stand_id) || !sku) throw new Error(`mall-links.csv ${index + 2}行目: stand_id・sku が不正です`);
    if (seen.has(stand_id)) throw new Error(`mall-links.csv ${index + 2}行目: ${stand_id} が重複しています`);
    seen.add(stand_id);
    const pages: MallPages = { amazon: amazon || null, rakuten: rakuten || null, yahoo: yahoo || null };
    for (const mall of Object.keys(patterns) as (keyof MallPages)[]) {
      const url = pages[mall];
      if (url && !patterns[mall].test(url)) throw new Error(`mall-links.csv ${index + 2}行目: ${mall} のURLの形が違います（${url}）`);
    }
    if (jan && !isJan(jan)) throw new Error(`mall-links.csv ${index + 2}行目: JAN コードが不正です（${jan}）`);
    return { stand_id, sku, ...pages, jan: jan || null };
  });
}

const byStand = new Map(parseMallLinks(mallLinksCsv).map(row => [row.stand_id, row]));

/** そのスタンドの各モールの商品ページ。登録が無ければ null。 */
export function mallPagesFor(standId: string): MallPages | null {
  return byStand.get(standId) ?? null;
}

/** そのスタンドの JAN コード。登録が無ければ null。 */
export function janFor(standId: string): string | null {
  return byStand.get(standId)?.jan ?? null;
}
