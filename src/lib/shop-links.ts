import shopLinksCsv from '../../data/shop-links.csv?raw';

/**
 * 商品（スタンド・壁掛け金具、テレビ）ごとの、モール・店舗の商品ページURL（data/shop-links.csv）。
 * 1行 = 1商品 × 1店舗。店舗を増やすときは shops に1件足し、CSV に行を足すだけでよい。
 *
 *   item_type: stand（stands.csv の id）／tv（televisions.csv の id）
 *   item_id:   その ID
 *   label:     人が読むための品番・型番（stands.csv の sku／televisions.csv の model と同じ）
 *   shop:      shops のキー
 *   url:       商品ページ。shops[shop].pattern の形のものだけ（検索結果・転送URLは入れない）
 *
 * 登録の無い店舗のボタンは出さない。価格・在庫は持たない（Yahoo!・楽天市場は商品検索APIで別に確認する）。
 */
export const shopLinkColumns = ['item_type', 'item_id', 'label', 'shop', 'url'] as const;
export const shopItemTypes = ['stand', 'tv'] as const;
export type ShopItemType = typeof shopItemTypes[number];

export interface ShopInfo {
  /** ボタンの表示名。 */
  name: string;
  /** 商品ページURLとして許す形。誤ったURLやアフィリエイト以外への転送を入れないため。 */
  pattern: RegExp;
  /** この店舗のリンクを持てる商品の種類。 */
  itemTypes: readonly ShopItemType[];
}

/** 店舗の一覧。並び順はボタンの表示順。 */
export const shops = {
  amazon: { name: 'Amazon', pattern: /^https:\/\/www\.amazon\.co\.jp\/dp\/[A-Z0-9]{10}\/$/u, itemTypes: ['stand', 'tv'] },
  rakuten: { name: '楽天市場', pattern: /^https:\/\/item\.rakuten\.co\.jp\/[a-z0-9_-]+\/[a-z0-9_-]+\/$/u, itemTypes: ['stand', 'tv'] },
  yahoo: { name: 'Yahoo!ショッピング', pattern: /^https:\/\/store\.shopping\.yahoo\.co\.jp\/[a-z0-9_-]+\/[a-z0-9_-]+\.html$/u, itemTypes: ['stand'] },
} as const satisfies Record<string, ShopInfo>;
export type ShopId = keyof typeof shops;
export const shopIds = Object.keys(shops) as ShopId[];
const isShopId = (value: string): value is ShopId => Object.hasOwn(shops, value);

export interface ShopLink { item_type: ShopItemType; item_id: string; label: string; shop: ShopId; url: string }

/** CSV を読んで検証する。URL・品番にカンマ・引用符は使わない前提の単純な形式。 */
export function parseShopLinks(text: string): ShopLink[] {
  const lines = text.replace(/^﻿/u, '').split(/\r?\n/u).map(line => line.trim()).filter(Boolean);
  const header = lines.shift()?.split(',');
  if (!header || header.join(',') !== shopLinkColumns.join(',')) throw new Error(`shop-links.csv: ヘッダーは ${shopLinkColumns.join(',')}`);
  const seen = new Set<string>();
  return lines.map((line, index) => {
    const where = `shop-links.csv ${index + 2}行目`;
    const cells = line.split(',').map(cell => cell.trim());
    if (cells.length !== shopLinkColumns.length) throw new Error(`${where}: 列の数が違います`);
    const [itemType = '', itemId = '', label = '', shop = '', url = ''] = cells;
    if (!(shopItemTypes as readonly string[]).includes(itemType)) throw new Error(`${where}: item_type は ${shopItemTypes.join('・')} のどれかです（${itemType}）`);
    if (!/^[a-z0-9-]+$/u.test(itemId) || !label) throw new Error(`${where}: item_id・label が不正です`);
    if (!isShopId(shop)) throw new Error(`${where}: shop は ${shopIds.join('・')} のどれかです（${shop}）`);
    const info: ShopInfo = shops[shop];
    if (!info.itemTypes.includes(itemType as ShopItemType)) throw new Error(`${where}: ${info.name} のリンクは ${itemType} には登録できません`);
    if (!info.pattern.test(url)) throw new Error(`${where}: ${info.name} の商品ページURLの形が違います（${url}）`);
    const key = `${itemType}:${itemId}:${shop}`;
    if (seen.has(key)) throw new Error(`${where}: ${itemId} の ${info.name} が重複しています`);
    seen.add(key);
    return { item_type: itemType as ShopItemType, item_id: itemId, label, shop, url };
  });
}

export type ShopPages = Partial<Record<ShopId, string>>;

/** 商品ごとの店舗ページ（item_type:item_id → 店舗 → URL）。 */
export function indexShopLinks(rows: readonly ShopLink[]): Map<string, ShopPages> {
  const index = new Map<string, ShopPages>();
  for (const row of rows) {
    const key = `${row.item_type}:${row.item_id}`;
    index.set(key, { ...index.get(key), [row.shop]: row.url });
  }
  return index;
}

const table = indexShopLinks(parseShopLinks(shopLinksCsv));

/** その商品の店舗ページ。登録が無ければ空のオブジェクト。 */
export function shopPagesFor(itemType: ShopItemType, itemId: string, index: ReadonlyMap<string, ShopPages> = table): ShopPages {
  return index.get(`${itemType}:${itemId}`) ?? {};
}

/** その商品の、ある店舗のページ。登録が無ければ null。 */
export function shopPage(itemType: ShopItemType, itemId: string, shop: ShopId, index: ReadonlyMap<string, ShopPages> = table): string | null {
  return shopPagesFor(itemType, itemId, index)[shop] ?? null;
}
