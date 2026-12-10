import tvAmazonLinksCsv from '../../data/tv-amazon-links.csv?raw';
import tvRakutenLinksCsv from '../../data/tv-rakuten-links.csv?raw';

/**
 * テレビ本体のモールの商品ページ。型番ページの「このテレビを Amazon／楽天市場で見る」に使う
 * （バリューコマースの MyLink で包む）。
 *
 * - Amazon：data/tv-amazon-links.csv（television_id,model,amazon_url）。型番が商品名と完全に一致する新品の /dp/ASIN/。
 * - 楽天市場：data/tv-rakuten-links.csv（television_id,model,rakuten_url）。商品名に型番がそのまま含まれる新品の出品で、
 *   大手家電量販店の楽天店を優先して1店選ぶ。
 * - 見つからない機種は行を作らない（ボタンなし）。画像・価格は使わない（商品画像は Yahoo!ショッピングのまま）。
 */
export type TvMall = 'amazon' | 'rakuten';

const specs: Record<TvMall, { file: string; column: string; name: string; pattern: RegExp }> = {
  amazon: { file: 'tv-amazon-links.csv', column: 'amazon_url', name: 'Amazon', pattern: /^https:\/\/www\.amazon\.co\.jp\/dp\/[A-Z0-9]{10}\/$/u },
  rakuten: { file: 'tv-rakuten-links.csv', column: 'rakuten_url', name: '楽天市場', pattern: /^https:\/\/item\.rakuten\.co\.jp\/[a-z0-9_-]+\/[a-z0-9_-]+\/$/u },
};

export interface TvMallLink { television_id: string; model: string; url: string }

/** CSV を読んで検証する。URL にカンマ・引用符は使わない前提の単純な形式。 */
export function parseTvMallLinks(text: string, mall: TvMall): TvMallLink[] {
  const { file, column, name, pattern } = specs[mall];
  const columns = ['television_id', 'model', column];
  const lines = text.replace(/^﻿/u, '').split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  const header = lines.shift()?.split(',');
  if (!header || header.join(',') !== columns.join(',')) throw new Error(`${file}: ヘッダーは ${columns.join(',')}`);
  const seen = new Set<string>();
  return lines.map((line, index) => {
    const cells = line.split(',').map(cell => cell.trim());
    if (cells.length !== columns.length) throw new Error(`${file} ${index + 2}行目: 列の数が違います`);
    const [television_id = '', model = '', url = ''] = cells;
    if (!/^[a-z0-9-]+$/u.test(television_id) || !model) throw new Error(`${file} ${index + 2}行目: television_id・model が不正です`);
    if (seen.has(television_id)) throw new Error(`${file} ${index + 2}行目: ${television_id} が重複しています`);
    seen.add(television_id);
    if (!pattern.test(url)) throw new Error(`${file} ${index + 2}行目: ${name} の商品ページURLの形が違います（${url}）`);
    return { television_id, model, url };
  });
}

const pages: Record<TvMall, Map<string, string>> = {
  amazon: new Map(parseTvMallLinks(tvAmazonLinksCsv, 'amazon').map(row => [row.television_id, row.url])),
  rakuten: new Map(parseTvMallLinks(tvRakutenLinksCsv, 'rakuten').map(row => [row.television_id, row.url])),
};

/** そのテレビのモールの商品ページ。登録が無ければ null。 */
export function tvMallPage(mall: TvMall, televisionId: string): string | null {
  return pages[mall].get(televisionId) ?? null;
}

export const tvMallNames: Record<TvMall, string> = { amazon: specs.amazon.name, rakuten: specs.rakuten.name };
