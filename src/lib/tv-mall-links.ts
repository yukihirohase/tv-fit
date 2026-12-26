import { shopPage, shops } from './shop-links';

/**
 * テレビ本体のモールの商品ページ（data/shop-links.csv の item_type=tv）。型番ページの
 * 「このテレビを Amazon／楽天市場で見る」に使う（Amazon はアソシエイトの直接リンク、楽天市場はバリューコマースの MyLink）。
 *
 * - Amazon：型番が商品名と完全に一致する新品の /dp/ASIN/。
 * - 楽天市場：商品名に型番がそのまま含まれる新品の出品で、大手家電量販店の楽天店を優先して1店選ぶ。
 * - 見つからない機種は行を作らない（ボタンなし）。画像・価格は使わない（商品画像は Yahoo!ショッピングのまま）。
 */
export type TvMall = 'amazon' | 'rakuten';

/** そのテレビのモールの商品ページ。登録が無ければ null。 */
export function tvMallPage(mall: TvMall, televisionId: string): string | null {
  return shopPage('tv', televisionId, mall);
}

export const tvMallNames: Record<TvMall, string> = { amazon: shops.amazon.name, rakuten: shops.rakuten.name };
