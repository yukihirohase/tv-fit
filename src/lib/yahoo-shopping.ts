import type { Observation, ParsedOffer } from './offers';

/**
 * Yahoo!ショッピング商品検索API（v3）から、サンワダイレクトの Yahoo!店（ストアID sanwadirect）の
 * 価格・在庫・画像を取り、バリューコマース経由のアフィリエイトリンクを作る。
 * 仕様: https://developer.yahoo.co.jp/webapi/shopping/v3/itemsearch.html
 *
 * - アプリケーションID（Client ID）は Cloudflare のシークレット YAHOO_APP_ID に置く。
 * - アフィリエイトは、バリューコマースの Yahoo!ショッピングのプログラムで発行した sid / pid
 *   （シークレット YAHOO_VC_SID / YAHOO_VC_PID）で、商品ページへのリンクを包んで作る。
 * - 検索結果の表示には「Web Services by Yahoo! JAPAN」のクレジット表示が必要（フッターに表示）。
 */
export const YAHOO_SEARCH_URL = 'https://shopping.yahooapis.jp/ShoppingWebService/V3/itemSearch';
/** サンワダイレクトの Yahoo!店のストアID。商品コードは `sanwadirect_<型番の小文字>`。 */
export const YAHOO_SANWA_SELLER = 'sanwadirect';

const ITEM_HOST = 'store.shopping.yahoo.co.jp';

export interface YahooCredentials {
  appId: string;
  /** バリューコマースのサイトID・プログラムID。無ければアフィリエイトにしない。 */
  vcSid?: string | null;
  vcPid?: string | null;
}

interface YahooImage { small?: unknown; medium?: unknown }
export interface YahooHit {
  code?: unknown;
  url?: unknown;
  price?: unknown;
  /** 通常価格・セール価格・セール期間（UNIX 秒）。セールでなければ discountedPrice などは null。 */
  priceLabel?: { defaultPrice?: unknown; discountedPrice?: unknown; periodStart?: unknown; periodEnd?: unknown } | null;
  inStock?: unknown;
  image?: YahooImage;
  exImage?: { url?: unknown };
  janCode?: unknown;
  seller?: { sellerId?: unknown };
}

/** その商品の Yahoo!店での商品ページ（型番から決まる）。 */
export function yahooItemUrl(sku: string, seller = YAHOO_SANWA_SELLER): string {
  return `https://${ITEM_HOST}/${seller}/${encodeURIComponent(sku.trim().toLowerCase())}.html`;
}

function httpsUrl(value: unknown, host?: string): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol === 'http:') url.protocol = 'https:';
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    if (host && url.hostname !== host) return null;
    return url.href;
  } catch { return null; }
}

/** sid / pid は数字だけ（それ以外はリンクに使わない）。 */
const vcId = (value: string | null | undefined) => typeof value === 'string' && /^\d{1,12}$/u.test(value.trim()) ? value.trim() : null;

/** バリューコマースのリンク（クリック計測）と表示数計測タグ。必ず対で使う。 */
export function vcAffiliate(pageUrl: string, sid: string | null | undefined, pid: string | null | undefined): { affiliate_url: string; pv_img_url: string } | null {
  const s = vcId(sid), p = vcId(pid);
  if (!s || !p) return null;
  return {
    affiliate_url: `https://ck.jp.ap.valuecommerce.com/servlet/referral?sid=${s}&pid=${p}&vc_url=${encodeURIComponent(pageUrl)}`,
    pv_img_url: `https://ad.jp.ap.valuecommerce.com/servlet/gifbanner?sid=${s}&pid=${p}`,
  };
}

/** 検索結果から、そのストアのその型番の商品を選ぶ（商品コードの完全一致だけ。似た型番を拾わない）。 */
export function matchYahooHit(hits: readonly YahooHit[], sku: string, seller = YAHOO_SANWA_SELLER): YahooHit | null {
  const code = `${seller}_${sku.trim().toLowerCase()}`;
  return hits.find(hit => typeof hit.code === 'string' && hit.code.toLowerCase() === code
    && (hit.seller?.sellerId === undefined || hit.seller.sellerId === seller)) ?? null;
}

const yen = (value: unknown): number | null => {
  const raw = typeof value === 'number' ? value : typeof value === 'string' && value.trim() ? Number(value) : Number.NaN;
  return Number.isFinite(raw) && raw > 0 && raw < 10_000_000 ? Math.round(raw) : null;
};
const epochSeconds = (value: unknown): number | null => {
  const raw = typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/u.test(value.trim()) ? Number(value) : Number.NaN;
  return Number.isFinite(raw) && raw > 0 ? raw * 1000 : null;
};

/**
 * セール中なら通常価格と終了日時。セール価格（discountedPrice）があり、表示価格が通常価格（defaultPrice）より安く、
 * セール期間中のときだけ。
 */
function yahooSale(hit: YahooHit, price: number | null, now: Date): { regular: number; endsAt: string | null } | null {
  const label = hit.priceLabel;
  if (!label || price === null || yen(label.discountedPrice) === null) return null;
  const regular = yen(label.defaultPrice);
  if (regular === null || regular <= price) return null;
  const start = epochSeconds(label.periodStart), end = epochSeconds(label.periodEnd);
  if ((start !== null && now.getTime() < start) || (end !== null && now.getTime() >= end)) return null;
  return { regular, endsAt: end !== null ? new Date(end).toISOString() : null };
}

/** 1件の検索結果を、保存する販売情報の形にする。価格は税込。 */
export function yahooHitOffer(hit: YahooHit, credentials: Pick<YahooCredentials, 'vcSid' | 'vcPid'> = {}, now: Date = new Date()): ParsedOffer & { url: string | null } {
  const price_jpy = yen(hit.price);
  const sale = yahooSale(hit, price_jpy, now);
  const url = httpsUrl(hit.url, ITEM_HOST);
  const affiliate = url ? vcAffiliate(url, credentials.vcSid, credentials.vcPid) : null;
  return {
    url,
    price_jpy,
    regular_price_jpy: sale?.regular ?? null,
    sale_ends_at: sale?.endsAt ?? null,
    availability: hit.inStock === true ? 'in_stock' : hit.inStock === false ? 'out_of_stock' : 'unknown',
    image_url: httpsUrl(hit.exImage?.url) ?? httpsUrl(hit.image?.medium) ?? httpsUrl(hit.image?.small),
    mpn: typeof hit.code === 'string' ? hit.code.replace(/^[^_]+_/u, '').toUpperCase() : null,
    affiliate_url: affiliate?.affiliate_url ?? null,
    pv_img_url: affiliate?.pv_img_url ?? null,
  };
}

/**
 * Yahoo! API のエラー応答を「Yahoo API HTTP 403 <理由>」にする。
 * 本文は JSON（{"Error":{"Message":...}}）か XML（<Message>...</Message>）。読めなければ状態コードだけ。
 */
export async function yahooErrorDetail(response: Response): Promise<string> {
  let text = '';
  try { text = await response.text(); } catch { /* 状態コードだけ */ }
  let message: unknown = null;
  try { message = (JSON.parse(text) as { Error?: { Message?: unknown } } | null)?.Error?.Message; } catch { /* XML など */ }
  if (typeof message !== 'string') message = /<Message>([\s\S]*?)<\/Message>/u.exec(text)?.[1] ?? null;
  const reason = typeof message === 'string' ? message.replace(/\s+/gu, ' ').trim() : '';
  return `Yahoo API HTTP ${response.status}${reason ? ` ${reason}` : ''}`.slice(0, 300);
}

/**
 * 型番で公式ストアを検索し、結果を分類する。
 * 公式ストアに無い・API の不調は「一時的なエラー」とし、販売終了とは数えない
 * （Yahoo!ショッピングのボタンは検索結果へのリンクになるだけ）。
 */
export async function observeYahooShopping(sku: string, credentials: YahooCredentials, fetcher: typeof fetch = fetch): Promise<Observation> {
  const url = new URL(YAHOO_SEARCH_URL);
  url.searchParams.set('appid', credentials.appId);
  url.searchParams.set('query', sku);
  url.searchParams.set('seller_id', YAHOO_SANWA_SELLER);
  url.searchParams.set('results', '20');
  url.searchParams.set('image_size', '600');
  let response: Response;
  try {
    response = await fetcher(url.href, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
  } catch (error) {
    return { kind: 'error', detail: error instanceof Error ? `Yahoo API ${error.name}: ${error.message}`.slice(0, 200) : 'Yahoo API fetch failed' };
  }
  if (!response.ok) return { kind: 'error', detail: await yahooErrorDetail(response) };
  let data: { hits?: unknown };
  try { data = await response.json() as typeof data; } catch { return { kind: 'error', detail: 'Yahoo API: JSON を読めませんでした' }; }
  const hits = Array.isArray(data.hits) ? data.hits.filter((hit): hit is YahooHit => hit !== null && typeof hit === 'object') : [];
  const hit = matchYahooHit(hits, sku);
  if (!hit) return { kind: 'error', detail: `Yahoo API: 公式ストアに該当商品なし（検索結果 ${hits.length}件）` };
  const { url: _itemUrl, ...offer } = yahooHitOffer(hit, credentials);
  return { kind: 'found', offer };
}

/**
 * 公式ストアの無い商品（ハヤミ工産など）を JAN コードで検索し、在庫ありで最安の出品を選ぶ。
 * 在庫ありの出品が無ければ、最安の出品を「在庫なし」として記録する。JAN コードが一致しない出品は使わない。
 * 返す url は選んだ出品の商品ページ（毎回変わりうる）。見つからない・API の不調は一時的なエラー。
 */
export function pickLowestYahooHit(hits: readonly YahooHit[], jan: string): YahooHit | null {
  const priceOf = (hit: YahooHit) => yahooHitOffer(hit).price_jpy;
  const candidates = hits.filter(hit => hit.janCode === jan && priceOf(hit) !== null && httpsUrl(hit.url, ITEM_HOST));
  const cheapest = (list: YahooHit[]) => list.reduce<YahooHit | null>((best, hit) => best && priceOf(best)! <= priceOf(hit)! ? best : hit, null);
  return cheapest(candidates.filter(hit => hit.inStock === true)) ?? cheapest(candidates);
}

/** 登録済みの商品ページ（`https://store.shopping.yahoo.co.jp/<ストアID>/<商品コード>.html`）のストアIDと商品コード。 */
export function yahooPageParts(pageUrl: string): { seller: string; code: string } | null {
  const match = /^https:\/\/store\.shopping\.yahoo\.co\.jp\/([a-z0-9_-]+)\/([a-z0-9_-]+)\.html$/u.exec(pageUrl);
  return match ? { seller: match[1]!, code: match[2]! } : null;
}

/** 検索結果から、登録済みの商品ページそのものの出品を選ぶ（商品コード `<ストアID>_<商品コード>` か商品ページURLの一致）。 */
export function matchYahooPage(hits: readonly YahooHit[], pageUrl: string): YahooHit | null {
  const parts = yahooPageParts(pageUrl);
  if (!parts) return null;
  const code = `${parts.seller}_${parts.code}`;
  return hits.find(hit => (typeof hit.code === 'string' && hit.code.toLowerCase() === code) || httpsUrl(hit.url, ITEM_HOST)?.split('?')[0] === pageUrl) ?? null;
}

/**
 * 公式ストアの無いメーカー（EQUALS など）で、モールの商品ページを登録した商品（data/mall-links.csv の yahoo_url）の
 * 価格・在庫・画像。そのストアに絞って JAN コード（無ければ型番）で検索し、登録した商品ページの出品だけを使う。
 * 見つからない・API の不調は一時的なエラー（販売終了とは数えない）。
 */
export async function observeYahooPage(pageUrl: string, search: { jan: string | null; sku: string }, credentials: YahooCredentials, fetcher: typeof fetch = fetch): Promise<Observation> {
  const parts = yahooPageParts(pageUrl);
  if (!parts) return { kind: 'error', detail: `Yahoo: 商品ページのURLの形が違います（${pageUrl}）` };
  const url = new URL(YAHOO_SEARCH_URL);
  url.searchParams.set('appid', credentials.appId);
  if (search.jan) url.searchParams.set('jan_code', search.jan);
  else url.searchParams.set('query', search.sku);
  url.searchParams.set('seller_id', parts.seller);
  url.searchParams.set('results', '50');
  url.searchParams.set('image_size', '600');
  let response: Response;
  try {
    response = await fetcher(url.href, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
  } catch (error) {
    return { kind: 'error', detail: error instanceof Error ? `Yahoo API ${error.name}: ${error.message}`.slice(0, 200) : 'Yahoo API fetch failed' };
  }
  if (!response.ok) return { kind: 'error', detail: await yahooErrorDetail(response) };
  let data: { hits?: unknown };
  try { data = await response.json() as typeof data; } catch { return { kind: 'error', detail: 'Yahoo API: JSON を読めませんでした' }; }
  const hits = Array.isArray(data.hits) ? data.hits.filter((hit): hit is YahooHit => hit !== null && typeof hit === 'object') : [];
  const hit = matchYahooPage(hits, pageUrl);
  if (!hit) return { kind: 'error', detail: `Yahoo API: 登録した商品ページの出品なし（${parts.seller}、検索結果 ${hits.length}件）` };
  const { url: _itemUrl, ...offer } = yahooHitOffer(hit, credentials);
  return { kind: 'found', offer };
}

export async function observeYahooLowest(jan: string, credentials: YahooCredentials, fetcher: typeof fetch = fetch): Promise<{ observation: Observation; url: string | null }> {
  const url = new URL(YAHOO_SEARCH_URL);
  url.searchParams.set('appid', credentials.appId);
  url.searchParams.set('jan_code', jan);
  url.searchParams.set('sort', '+price');
  url.searchParams.set('results', '50');
  url.searchParams.set('image_size', '600');
  const failed = (detail: string) => ({ observation: { kind: 'error', detail } as Observation, url: null });
  let response: Response;
  try {
    response = await fetcher(url.href, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(20_000) });
  } catch (error) {
    return failed(error instanceof Error ? `Yahoo API ${error.name}: ${error.message}`.slice(0, 200) : 'Yahoo API fetch failed');
  }
  if (!response.ok) return failed(await yahooErrorDetail(response));
  let data: { hits?: unknown };
  try { data = await response.json() as typeof data; } catch { return failed('Yahoo API: JSON を読めませんでした'); }
  const hits = Array.isArray(data.hits) ? data.hits.filter((hit): hit is YahooHit => hit !== null && typeof hit === 'object') : [];
  const hit = pickLowestYahooHit(hits, jan);
  if (!hit) return failed(`Yahoo API: JAN ${jan} の出品なし（検索結果 ${hits.length}件）`);
  const { url: itemUrl, ...offer } = yahooHitOffer(hit, credentials);
  return { observation: { kind: 'found', offer }, url: itemUrl };
}
