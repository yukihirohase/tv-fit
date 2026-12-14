import type { Stand } from './data';
import { isAutoCheckedShop, nextOffer, observeOffer, offerTargetUrl, RAKUTEN_SHOP, shopForUrl, shops, YAHOO_SHOP, yahooMirroredShops, type Observation, type Offer } from './offers';
import { observeYahooLowest, observeYahooPage, observeYahooShopping, yahooItemUrl, type YahooCredentials } from './yahoo-shopping';
import { janFor, mallPagesFor } from './mall-links';
import { observeRakuten, type RakutenShoppingCredentials } from './rakuten-shopping';
import { deleteOffer, ensureOffersTable, readOffers, saveOffer, type OfferDatabase } from './offer-store';
import { observeValueCommerce } from './valuecommerce';

export interface OfferCheckOptions {
  db: OfferDatabase;
  stands: readonly Pick<Stand, 'id' | 'product_url' | 'sku'>[];
  /** バリューコマース商品APIのトークン（Cloudflare のシークレット VC_API_TOKEN）。 */
  vcToken?: string | null;
  /** Yahoo!ショッピング商品検索APIの設定（シークレット YAHOO_APP_ID / YAHOO_VC_SID / YAHOO_VC_PID）。 */
  yahoo?: YahooCredentials | null;
  /** 楽天市場商品検索APIの設定（シークレット RAKUTEN_APP_ID / RAKUTEN_ACCESS_KEY）。 */
  rakuten?: RakutenShoppingCredentials | null;
  /** スタンドの楽天市場の商品ページ。既定は data/shop-links.csv。 */
  rakutenPageOf?: (standId: string) => string | null;
  fetcher?: typeof fetch;
  now?: () => Date;
  /** 販売サイトに負荷をかけないよう、1件ごとに空ける時間。 */
  delayMs?: number;
  sleep?: (ms: number) => Promise<void>;
  /** 確認する販売店。既定は shops の source とトークンの有無で決める。 */
  isChecked?: (shop: string) => boolean;
  /** スタンドの JAN コード。既定は data/stand-codes.csv。 */
  janOf?: (standId: string) => string | null;
  /** スタンドの Yahoo!ショッピングの商品ページ。既定は data/shop-links.csv。 */
  yahooPageOf?: (standId: string) => string | null;
}

export interface OfferCheckResult { checked: number; found: number; missing: number; errors: number; removed: number }

/**
 * 登録済みスタンドの販売ページを1件ずつ確認し、販売情報の表を更新する。
 * 対応していない販売店のリンクは飛ばす。
 */
export async function runOfferCheck(options: OfferCheckOptions): Promise<OfferCheckResult> {
  const { db, stands, vcToken = null, yahoo = null, fetcher = fetch, now = () => new Date(), delayMs = 1000, janOf = janFor, rakuten = null, rakutenPageOf = (id: string) => mallPagesFor(id)?.rakuten ?? null, yahooPageOf = (id: string) => mallPagesFor(id)?.yahoo ?? null } = options;
  const isChecked = options.isChecked ?? ((shop: string) => isAutoCheckedShop(shop, { vcToken, yahooAppId: yahoo?.appId ?? null, rakutenAppId: rakuten?.appId ?? null }));
  const observe = (shop: string, url: string, sku: string): Promise<Observation> => {
    const source = shops[shop]?.source;
    if (source === 'yahoo') return yahoo ? observeYahooShopping(sku, yahoo, fetcher) : Promise.resolve({ kind: 'error', detail: 'Yahoo API: アプリケーションID未設定' });
    return source === 'valuecommerce' && vcToken ? observeValueCommerce(url, sku, vcToken, fetcher) : observeOffer(url, fetcher);
  };
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
  await ensureOffersTable(db);
  const previous = new Map((await readOffers(db)).map(offer => [`${offer.stand_id}:${offer.shop}`, offer]));
  const result: OfferCheckResult = { checked: 0, found: 0, missing: 0, errors: 0, removed: 0 };
  const current = new Set<string>();
  const observed: { key: string; base: Pick<Offer, 'stand_id' | 'shop' | 'url'>; observation: Observation; at: Date }[] = [];
  const pause = async () => { if (observed.length > 0) await sleep(delayMs); };
  for (const stand of stands) {
    const shop = stand.product_url ? shopForUrl(stand.product_url) : null;
    const targets: { shop: string; url: string }[] = [];
    if (shop && isChecked(shop)) targets.push({ shop, url: offerTargetUrl(stand.product_url!) });
    // 直販サイトで売っている商品は、Yahoo!ショッピングの公式ストアの出品も確認する。
    if (shop && yahooMirroredShops.includes(shop) && yahoo && isChecked(YAHOO_SHOP)) targets.push({ shop: YAHOO_SHOP, url: yahooItemUrl(stand.sku) });
    for (const target of targets) {
      const key = `${stand.id}:${target.shop}`;
      current.add(key);
      await pause();
      observed.push({ key, base: { stand_id: stand.id, shop: target.shop, url: target.url }, observation: await observe(target.shop, target.url, stand.sku), at: now() });
    }
    // 直販サイトで価格を取れない商品（公式ストアの無いメーカー、EQUALS など）は、登録済みの Yahoo!ショッピングの
    // 商品ページがあればその出品の価格・在庫・画像を取る。
    const yahooPage = shop ? null : yahooPageOf(stand.id);
    if (yahooPage && yahoo && isChecked(YAHOO_SHOP)) {
      const key = `${stand.id}:${YAHOO_SHOP}`;
      current.add(key);
      await pause();
      observed.push({ key, base: { stand_id: stand.id, shop: YAHOO_SHOP, url: yahooPage }, observation: await observeYahooPage(yahooPage, { jan: janOf(stand.id), sku: stand.sku }, yahoo, fetcher), at: now() });
    }
    // 商品ページの登録が無ければ、JAN コードで Yahoo!ショッピングの在庫ありで最安の出品を探す。
    // 商品ページは毎回選んだ出品のもの。見つからなければ前回の商品ページを残す。
    const jan = shop || yahooPage ? null : janOf(stand.id);
    if (jan && yahoo && isChecked(YAHOO_SHOP)) {
      const key = `${stand.id}:${YAHOO_SHOP}`;
      current.add(key);
      await pause();
      const { observation, url } = await observeYahooLowest(jan, yahoo, fetcher);
      const fallback = previous.get(key)?.url ?? `https://shopping.yahoo.co.jp/search?p=${jan}`;
      observed.push({ key, base: { stand_id: stand.id, shop: YAHOO_SHOP, url: url ?? fallback }, observation, at: now() });
    }
    // 楽天市場：登録済みの商品ページ（無ければ JAN で探した出品）の価格・在庫・画像。
    const rakutenPage = rakutenPageOf(stand.id);
    const rakutenJan = rakutenPage ? null : janOf(stand.id);
    if (rakuten && isChecked(RAKUTEN_SHOP) && (rakutenPage || rakutenJan)) {
      const key = `${stand.id}:${RAKUTEN_SHOP}`;
      current.add(key);
      await pause();
      const { observation, url } = await observeRakuten({ sku: stand.sku, pageUrl: rakutenPage, jan: rakutenJan }, rakuten, fetcher);
      const fallback = previous.get(key)?.url ?? rakutenPage ?? 'https://www.rakuten.co.jp/';
      observed.push({ key, base: { stand_id: stand.id, shop: RAKUTEN_SHOP, url: url ?? fallback }, observation, at: now() });
    }
  }
  // 1件も商品情報を読めなかった回は、販売店側の障害やアクセス制限とみなす。
  // 「見つからない」を数えると全商品が販売終了扱いになってしまうため、一時的なエラーとして記録する。
  const anyFound = observed.some(item => item.observation.kind === 'found');
  for (const item of observed) {
    const observation: Observation = !anyFound && observed.length > 1 && item.observation.kind === 'missing'
      ? { kind: 'error', detail: `全件で取得できず保留: ${item.observation.detail}`.slice(0, 300) }
      : item.observation;
    await saveOffer(db, nextOffer(previous.get(item.key) ?? null, item.base, observation, item.at));
    result.checked += 1;
    if (observation.kind === 'found') result.found += 1;
    else if (observation.kind === 'missing') result.missing += 1;
    else result.errors += 1;
  }
  // スタンドが1件も読めなかったときは、読み込みの失敗とみなして何も消さない。
  for (const [key, offer] of stands.length > 0 ? previous : []) {
    if (current.has(key)) continue;
    await deleteOffer(db, offer.stand_id, offer.shop);
    result.removed += 1;
  }
  return result;
}
