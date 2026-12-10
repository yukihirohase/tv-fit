import tvAmazonLinksCsv from '../../data/tv-amazon-links.csv?raw';

/**
 * テレビ本体の Amazon の商品ページ（data/tv-amazon-links.csv）。
 * 型番ページの「このテレビを Amazon で見る」ボタンに使う（バリューコマースの MyLink で包む）。
 *
 * - 型番が商品名と完全に一致する新品の商品ページ（/dp/ASIN/）だけを登録する。見つからない機種は行を作らない。
 * - Amazon の画像・価格は使わない（PA-API が必要。商品画像は Yahoo!ショッピングのまま）。
 */
export const tvAmazonColumns = ['television_id', 'model', 'amazon_url'] as const;

export interface TvAmazonLink { television_id: string; model: string; amazon_url: string }

const AMAZON_DP = /^https:\/\/www\.amazon\.co\.jp\/dp\/[A-Z0-9]{10}\/$/u;

/** CSV を読んで検証する。URL にカンマ・引用符は使わない前提の単純な形式。 */
export function parseTvAmazonLinks(text: string): TvAmazonLink[] {
  const lines = text.replace(/^﻿/u, '').split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  const header = lines.shift()?.split(',');
  if (!header || header.join(',') !== tvAmazonColumns.join(',')) throw new Error(`tv-amazon-links.csv: ヘッダーは ${tvAmazonColumns.join(',')}`);
  const seen = new Set<string>();
  return lines.map((line, index) => {
    const cells = line.split(',').map(cell => cell.trim());
    if (cells.length !== tvAmazonColumns.length) throw new Error(`tv-amazon-links.csv ${index + 2}行目: 列の数が違います`);
    const [television_id = '', model = '', amazon_url = ''] = cells;
    if (!/^[a-z0-9-]+$/u.test(television_id) || !model) throw new Error(`tv-amazon-links.csv ${index + 2}行目: television_id・model が不正です`);
    if (seen.has(television_id)) throw new Error(`tv-amazon-links.csv ${index + 2}行目: ${television_id} が重複しています`);
    seen.add(television_id);
    if (!AMAZON_DP.test(amazon_url)) throw new Error(`tv-amazon-links.csv ${index + 2}行目: Amazon の商品ページURLの形が違います（${amazon_url}）`);
    return { television_id, model, amazon_url };
  });
}

const byTelevision = new Map(parseTvAmazonLinks(tvAmazonLinksCsv).map(row => [row.television_id, row.amazon_url]));

/** そのテレビの Amazon の商品ページ。登録が無ければ null。 */
export function tvAmazonPage(televisionId: string): string | null {
  return byTelevision.get(televisionId) ?? null;
}
