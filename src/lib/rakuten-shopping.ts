import type { Observation, ParsedOffer } from './offers';

/**
 * 楽天市場商品検索API（楽天ウェブサービス）から、スタンドの楽天市場での価格・在庫・画像を取る。
 * バリューコマースの商品APIには楽天市場の商品が無い（EC_CODE一覧、2026-12-10 確認）ため、楽天ウェブサービスを使う。
 *
 * - 認証はシークレット RAKUTEN_APP_ID（アプリID）と RAKUTEN_ACCESS_KEY（アクセスキー）。売れ筋順と共用。
 *   楽天ウェブサービスの管理画面で、アプリの「許可されたWebサイト」に tv-fit.com を登録しておく。
 * - 商品ページが登録済み（data/mall-links.csv）なら、その商品（ショップ:商品管理番号）だけを使う。
 * - 未登録なら JAN コードで検索し、商品名に型番を含む出品のうち在庫ありで最安のもの（無ければ最安）を選ぶ。
 * - アフィリエイトリンクは表示時にバリューコマースの MyLink 形式で作る（direct-affiliate.ts の mallMyLink）。
 * - 見つからない・API の不調は一時的なエラー（販売終了とは数えない）。
 */
export const RAKUTEN_SEARCH_URL = 'https://openapi.rakuten.co.jp/ichibams/api/IchibaItem/Search/20220601';

const ITEM_HOST = 'item.rakuten.co.jp';

export interface RakutenShoppingCredentials { appId: string; accessKey: string; referer?: string }

export interface RakutenHit {
  itemName?: unknown;
  itemPrice?: unknown;
  itemUrl?: unknown;
  itemCode?: unknown;
  availability?: unknown;
  mediumImageUrls?: unknown;
}

/** 商品ページURL（https://item.rakuten.co.jp/<ショップ>/<商品管理番号>/）から「ショップ:商品管理番号」を作る。 */
export function rakutenItemCode(pageUrl: string): string | null {
  try {
    const url = new URL(pageUrl);
    if (url.hostname !== ITEM_HOST) return null;
    const [shop, item] = url.pathname.split('/').filter(Boolean);
    return shop && item ? `${shop}:${item}` : null;
  } catch { return null; }
}

/** 商品ページURLをクエリ（アフィリエイト計測用の付加情報）を除いた https の形にする。 */
function itemPage(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  try {
    const url = new URL(value.trim());
    if (url.protocol === 'http:') url.protocol = 'https:';
    if (url.protocol !== 'https:' || url.hostname !== ITEM_HOST || url.username || url.password) return null;
    return `https://${ITEM_HOST}${url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`}`;
  } catch { return null; }
}

function imageUrl(value: unknown): string | null {
  const first = Array.isArray(value) ? value[0] : null;
  const text = typeof first === 'string' ? first : (first as { imageUrl?: unknown } | null)?.imageUrl;
  if (typeof text !== 'string') return null;
  try {
    const url = new URL(text);
    if (url.protocol === 'http:') url.protocol = 'https:';
    if (url.protocol !== 'https:') return null;
    // 検索結果の画像は 128px。大きめの 600px を指定する。
    if (url.searchParams.has('_ex')) url.searchParams.set('_ex', '600x600');
    return url.href;
  } catch { return null; }
}

const normalize = (value: unknown) => typeof value === 'string' ? value.normalize('NFKC').toLowerCase().replace(/[^a-z0-9]/gu, '') : '';

export function rakutenHitOffer(hit: RakutenHit): ParsedOffer {
  const raw = typeof hit.itemPrice === 'number' ? hit.itemPrice : typeof hit.itemPrice === 'string' ? Number(hit.itemPrice) : Number.NaN;
  return {
    price_jpy: Number.isFinite(raw) && raw > 0 && raw < 10_000_000 ? Math.round(raw) : null,
    availability: hit.availability === 1 || hit.availability === '1' ? 'in_stock' : hit.availability === 0 || hit.availability === '0' ? 'out_of_stock' : 'unknown',
    image_url: imageUrl(hit.mediumImageUrls),
    mpn: null,
    affiliate_url: null,
    pv_img_url: null,
  };
}

/** 登録済みの商品ページと同じ商品を選ぶ（商品管理番号の完全一致）。 */
export function matchRakutenHit(hits: readonly RakutenHit[], code: string): RakutenHit | null {
  return hits.find(hit => typeof hit.itemCode === 'string' && hit.itemCode.toLowerCase() === code.toLowerCase()) ?? null;
}

/** JAN で検索した結果から、商品名に型番を含む出品のうち在庫ありで最安（無ければ最安）を選ぶ。 */
export function pickLowestRakutenHit(hits: readonly RakutenHit[], sku: string): RakutenHit | null {
  const code = normalize(sku);
  const priceOf = (hit: RakutenHit) => rakutenHitOffer(hit).price_jpy;
  const candidates = hits.filter(hit => code && normalize(hit.itemName).includes(code) && priceOf(hit) !== null && itemPage(hit.itemUrl));
  const cheapest = (list: RakutenHit[]) => list.reduce<RakutenHit | null>((best, hit) => best && priceOf(best)! <= priceOf(hit)! ? best : hit, null);
  return cheapest(candidates.filter(hit => rakutenHitOffer(hit).availability === 'in_stock')) ?? cheapest(candidates);
}

export interface RakutenTarget { sku: string; pageUrl: string | null; jan: string | null }

/** 1スタンド分を調べる。url は選んだ商品の商品ページ（登録済みなら登録済みのもの）。 */
export async function observeRakuten(target: RakutenTarget, credentials: RakutenShoppingCredentials, fetcher: typeof fetch = fetch): Promise<{ observation: Observation; url: string | null }> {
  const code = target.pageUrl ? rakutenItemCode(target.pageUrl) : null;
  const failed = (detail: string) => ({ observation: { kind: 'error', detail } as Observation, url: null });
  if (!code && !target.jan) return failed('楽天API: 商品ページも JAN コードも無い');
  const referer = credentials.referer ?? 'https://tv-fit.com/';
  const url = new URL(RAKUTEN_SEARCH_URL);
  url.searchParams.set('applicationId', credentials.appId);
  url.searchParams.set('accessKey', credentials.accessKey);
  url.searchParams.set('format', 'json');
  url.searchParams.set('formatVersion', '2');
  url.searchParams.set('hits', '30');
  if (code) url.searchParams.set('itemCode', code);
  else {
    url.searchParams.set('keyword', target.jan!);
    url.searchParams.set('sort', '+itemPrice');
  }
  let response: Response;
  try {
    response = await fetcher(url.href, { headers: { Accept: 'application/json', Referer: referer, Origin: new URL(referer).origin }, signal: AbortSignal.timeout(20_000) });
  } catch (error) {
    return failed(error instanceof Error ? `楽天API ${error.name}: ${error.message}`.slice(0, 200) : '楽天API fetch failed');
  }
  type Body = { Items?: unknown; error?: unknown; error_description?: unknown };
  const body = await response.json().catch(() => null) as Body | null;
  if (!response.ok) {
    const message = [body?.error, body?.error_description].filter(value => typeof value === 'string').join(': ');
    return failed(`楽天API HTTP ${response.status}${message ? ` ${message}` : ''}`.slice(0, 300));
  }
  const hits = Array.isArray(body?.Items)
    ? body.Items.map(item => (item && typeof item === 'object' && 'Item' in item ? (item as { Item: unknown }).Item : item)).filter((hit): hit is RakutenHit => hit !== null && typeof hit === 'object')
    : [];
  const hit = code ? matchRakutenHit(hits, code) : pickLowestRakutenHit(hits, target.sku);
  if (!hit) return failed(code ? `楽天API: 登録済みの商品なし（検索結果 ${hits.length}件）` : `楽天API: JAN ${target.jan} で型番の一致する出品なし（検索結果 ${hits.length}件）`);
  return { observation: { kind: 'found', offer: rakutenHitOffer(hit) }, url: code ? target.pageUrl : itemPage(hit.itemUrl) };
}
