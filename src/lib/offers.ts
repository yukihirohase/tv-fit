/**
 * 販売店ごとの販売情報（価格・在庫・画像）。適合情報（CMS）とは別に、定期チェックで自動更新する。
 * 1スタンド × 1販売店 = 1件。販売店が増えても同じ形で保存する。
 */
export const availabilities = ['in_stock', 'out_of_stock', 'backorder', 'discontinued', 'unknown'] as const;
export type Availability = typeof availabilities[number];

export interface Offer {
  stand_id: string;
  shop: string;
  /** 実際に確認した販売ページ（アフィリエイトリンクを外したURL）。 */
  url: string;
  price_jpy: number | null;
  availability: Availability;
  image_url: string | null;
  /** 販売ページが示す商品型番。登録済みの型番と違えばリンク先の取り違えを疑う。 */
  mpn: string | null;
  /** 最後にチェックを試みた日時（ISO 8601）。 */
  checked_at: string;
  /** 最後に価格・在庫を読み取れた日時。 */
  last_success_at: string | null;
  /** 商品ページが見つからない状態が続いた回数。 */
  missing_count: number;
  /** 通信エラー等が続いた回数。 */
  error_count: number;
  last_error: string | null;
  /** ASP の商品データが返したアフィリエイトリンク（https）。無ければ販売ページへ直接リンクする。 */
  affiliate_url: string | null;
  /** アフィリエイトリンクと一緒に表示する表示数計測タグの画像URL（ASP の規約で必須）。 */
  pv_img_url: string | null;
  /** ASP の商品データの商品説明（サンワダイレクトの商品API）。無ければ null。 */
  description?: string | null;
  /** セール中の通常価格（税込）。セールでなければ null。price_jpy がセール価格。 */
  regular_price_jpy?: number | null;
  /** セールの終了日時（ISO 8601）。API が終了日時を返さなければ null。 */
  sale_ends_at?: string | null;
}

/**
 * 販売店の識別子と表示名。新しい販売店はここに足す。
 * source: 価格・在庫の取り方。
 *   'page'          販売ページの JSON-LD を直接読む
 *   'valuecommerce' バリューコマースの商品API（シークレット VC_API_TOKEN があるときだけ）
 *   'none'          取らない
 * サンワダイレクトは Cloudflare からのアクセスを HTTP 403 で拒否するため、ページは読まずに
 * バリューコマースの商品APIを使う（2026-11-24 提携承認）。
 */
// 'yahoo' は Yahoo!ショッピング商品検索API（シークレット YAHOO_APP_ID があるときだけ）。販売ページURLからではなく、
// 直販サイトで売っている商品の型番から公式ストアの出品を引く。
// 'rakuten' は楽天市場商品検索API（シークレット RAKUTEN_APP_ID・RAKUTEN_ACCESS_KEY があるときだけ）。
// 登録済みの楽天の商品ページ（無ければ JAN で探した出品）を確認する。販売ページURLから引く販売店ではないので hosts は空。
export type OfferSource = 'page' | 'valuecommerce' | 'yahoo' | 'rakuten' | 'none';
export const shops: Record<string, { name: string; hosts: readonly string[]; source: OfferSource }> = {
  sanwa_direct: { name: 'サンワダイレクト', hosts: ['direct.sanwa.co.jp'], source: 'valuecommerce' },
  // サンワダイレクトの Yahoo!店。バリューコマース経由で提携済み（2026-11-25）。
  // 直販サイトの無い商品は、JAN で選んだ在庫ありで最安の出品もこの行に記録する（2026-12-01）。
  yahoo_sanwa: { name: 'Yahoo!ショッピング', hosts: ['store.shopping.yahoo.co.jp'], source: 'yahoo' },
  // 楽天市場。バリューコマース経由で提携済み（2026-12-10）。価格・在庫・画像は楽天ウェブサービスから取る。
  rakuten: { name: '楽天市場', hosts: [], source: 'rakuten' },
};

/** 楽天市場の記録の販売店ID。 */
export const RAKUTEN_SHOP = 'rakuten';
/** Amazon の記録の販売店ID（価格を取る手段がまだ無いため、現在は記録しない）。 */
export const AMAZON_SHOP = 'amazon';

/**
 * 価格・画像を表示する販売店の優先順位：直販サイト ＞ Amazon ＞ 楽天市場 ＞ Yahoo!ショッピング。
 * 直販サイト（モール以外の販売店）は 0。
 */
export function shopPriority(shop: string): number {
  return shop === AMAZON_SHOP ? 1 : shop === RAKUTEN_SHOP ? 2 : shop === YAHOO_SHOP ? 3 : 0;
}

/** Yahoo!ショッピングの公式ストア（サンワダイレクト Yahoo!店）。 */
export const YAHOO_SHOP = 'yahoo_sanwa';
/** この販売店で売っている商品は、Yahoo!ショッピングの公式ストアも確認する。 */
export const yahooMirroredShops: readonly string[] = ['sanwa_direct'];

/** その販売店を今回確認するか。APIを使う販売店は、トークン・アプリケーションIDがあるときだけ。 */
export function isAutoCheckedShop(shop: string, credentials: { vcToken?: string | null; yahooAppId?: string | null; rakutenAppId?: string | null } = {}): boolean {
  const source = shops[shop]?.source;
  return source === 'page' || (source === 'valuecommerce' && !!credentials.vcToken) || (source === 'yahoo' && !!credentials.yahooAppId)
    || (source === 'rakuten' && !!credentials.rakutenAppId);
}

/**
 * Amazon・楽天市場・Yahoo!ショッピング。商品ページ（data/mall-links.csv、Yahoo!は商品検索APIで取れた出品）が
 * あるモールだけボタンを出す。推測でURLを作らず、検索結果へもリンクしない。
 */
export const malls = [
  { id: 'amazon', name: 'Amazon' },
  { id: 'rakuten', name: '楽天市場' },
  { id: 'yahoo', name: 'Yahoo!' },
] as const;
export type MallId = typeof malls[number]['id'];

/** 何回続けて「ページがない」と確認されたら販売終了とみなすか。一時的な障害で誤って隠さないため。 */
export const DISCONTINUED_AFTER_MISSES = 3;
/** これより古い価格は表示しない（購入先で確認してもらう）。 */
export const PRICE_FRESH_MS = 48 * 60 * 60 * 1000;

/**
 * アフィリエイトリンク（バリューコマース等）なら、包まれている販売ページのURLを取り出す。
 * それ以外はそのまま返す。
 */
const affiliateRedirectors: Record<string, string> = {
  'ck.jp.ap.valuecommerce.com': 'vc_url',
  'af.moshimo.com': 'url',
  'px.a8.net': 'a8ejpredirect',
};

export function offerTargetUrl(productUrl: string): string {
  try {
    const url = new URL(productUrl);
    const key = affiliateRedirectors[url.hostname];
    const inner = key ? url.searchParams.get(key) : null;
    if (inner && /^https:\/\//u.test(inner)) return offerTargetUrl(inner);
    return url.href;
  } catch {
    return productUrl;
  }
}

/** 販売ページのURLから販売店を判定する。未対応の販売店は null。 */
export function shopForUrl(productUrl: string): string | null {
  let host: string;
  try { host = new URL(offerTargetUrl(productUrl)).hostname; } catch { return null; }
  for (const [shop, { hosts }] of Object.entries(shops)) if (hosts.includes(host)) return shop;
  return null;
}

export interface ParsedOffer {
  price_jpy: number | null;
  availability: Availability;
  image_url: string | null;
  mpn: string | null;
  affiliate_url?: string | null;
  pv_img_url?: string | null;
  description?: string | null;
  /** セール中の通常価格。セールでなければ null（price_jpy がセール価格）。 */
  regular_price_jpy?: number | null;
  sale_ends_at?: string | null;
}

const schemaAvailability: Record<string, Availability> = {
  instock: 'in_stock',
  instoreonly: 'in_stock',
  onlineonly: 'in_stock',
  limitedavailability: 'in_stock',
  outofstock: 'out_of_stock',
  soldout: 'out_of_stock',
  backorder: 'backorder',
  preorder: 'backorder',
  presale: 'backorder',
  madetoorder: 'backorder',
  discontinued: 'discontinued',
};

function mapAvailability(value: unknown): Availability {
  if (typeof value !== 'string') return 'unknown';
  const key = value.replace(/^https?:\/\/schema\.org\//iu, '').toLowerCase();
  return schemaAvailability[key] ?? 'unknown';
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : value === undefined || value === null ? [] : [value];
}

function isType(node: Record<string, unknown>, type: string): boolean {
  return asArray(node['@type']).some(value => typeof value === 'string' && value.toLowerCase() === type.toLowerCase());
}

function findProducts(value: unknown, found: Record<string, unknown>[] = []): Record<string, unknown>[] {
  for (const item of asArray(value)) {
    if (item === null || typeof item !== 'object') continue;
    const node = item as Record<string, unknown>;
    if (isType(node, 'Product')) found.push(node);
    if (node['@graph']) findProducts(node['@graph'], found);
  }
  return found;
}

function httpsUrl(value: unknown): string | null {
  const candidate = asArray(value).map(item => typeof item === 'object' && item !== null ? (item as Record<string, unknown>).url : item)[0];
  if (typeof candidate !== 'string') return null;
  try {
    const url = new URL(candidate);
    return url.protocol === 'https:' && !url.username && !url.password ? url.href : null;
  } catch { return null; }
}

function priceOf(offer: Record<string, unknown>): number | null {
  const currency = offer.priceCurrency;
  if (typeof currency === 'string' && currency.toUpperCase() !== 'JPY') return null;
  const raw = offer.price ?? offer.lowPrice;
  const number = typeof raw === 'number' ? raw : typeof raw === 'string' && /^\d+(?:\.\d+)?$/u.test(raw.replace(/,/gu, '')) ? Number(raw.replace(/,/gu, '')) : Number.NaN;
  return Number.isFinite(number) && number > 0 && number < 10_000_000 ? Math.round(number) : null;
}

/**
 * 商品ページに埋め込まれた schema.org の Product（JSON-LD）から価格・在庫・画像を読み取る。
 * Google 向けの共通形式なので、多くの販売サイトで同じ読み方ができる。見つからなければ null。
 */
export function parseJsonLdOffer(html: string): ParsedOffer | null {
  const scripts = html.matchAll(/<script\b[^>]*type\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/giu);
  for (const [, body] of scripts) {
    let data: unknown;
    try { data = JSON.parse((body ?? "").trim()); } catch { continue; }
    for (const product of findProducts(data)) {
      const offers = asArray(product.offers).filter((item): item is Record<string, unknown> => item !== null && typeof item === 'object');
      const offer = offers.find(item => priceOf(item) !== null) ?? offers[0];
      if (!offer) continue;
      const mpn = typeof product.mpn === 'string' ? product.mpn.trim() : typeof product.sku === 'string' ? product.sku.trim() : null;
      return {
        price_jpy: priceOf(offer),
        availability: mapAvailability(offer.availability),
        image_url: httpsUrl(product.image),
        mpn: mpn || null,
      };
    }
  }
  return null;
}

/** 1回のチェック結果。 */
export type Observation =
  | { kind: 'found'; offer: ParsedOffer }
  /** 404/410、または商品情報のないページ（トップや一覧への転送など）。 */
  | { kind: 'missing'; detail: string }
  /** 5xx・通信エラーなど、商品の状態とは無関係かもしれない失敗。 */
  | { kind: 'error'; detail: string };

/** 前回の記録と今回の結果から、新しい記録を作る。 */
export function nextOffer(previous: Offer | null, base: Pick<Offer, 'stand_id' | 'shop' | 'url'>, observation: Observation, now: Date): Offer {
  const checked_at = now.toISOString();
  const kept = {
    price_jpy: previous?.price_jpy ?? null,
    availability: previous?.availability ?? 'unknown' as Availability,
    image_url: previous?.image_url ?? null,
    mpn: previous?.mpn ?? null,
    last_success_at: previous?.last_success_at ?? null,
    affiliate_url: previous?.affiliate_url ?? null,
    pv_img_url: previous?.pv_img_url ?? null,
    description: previous?.description ?? null,
    regular_price_jpy: previous?.regular_price_jpy ?? null,
    sale_ends_at: previous?.sale_ends_at ?? null,
  };
  if (observation.kind === 'found') {
    const { affiliate_url = null, pv_img_url = null, description = null, regular_price_jpy = null, sale_ends_at = null, ...offer } = observation.offer;
    return { ...base, ...offer, affiliate_url, pv_img_url, description, regular_price_jpy, sale_ends_at, checked_at, last_success_at: checked_at, missing_count: 0, error_count: 0, last_error: null };
  }
  if (observation.kind === 'missing') {
    const missing_count = (previous?.missing_count ?? 0) + 1;
    return {
      ...base, ...kept, checked_at, missing_count, error_count: 0, last_error: observation.detail,
      availability: missing_count >= DISCONTINUED_AFTER_MISSES ? 'discontinued' : kept.availability,
    };
  }
  return { ...base, ...kept, checked_at, missing_count: previous?.missing_count ?? 0, error_count: (previous?.error_count ?? 0) + 1, last_error: observation.detail };
}

/** 販売ページを取得して結果を分類する。 */
function bytesToLatin1(bytes: Uint8Array): string {
  let text = '';
  for (let i = 0; i < bytes.length; i += 8192) text += String.fromCharCode(...bytes.subarray(i, i + 8192));
  return text;
}

export async function observeOffer(url: string, fetcher: typeof fetch = fetch): Promise<Observation> {
  let response: Response;
  try {
    response = await fetcher(url, {
      redirect: 'follow',
      headers: { 'User-Agent': 'TVFIT-OfferCheck/1.0 (+https://tv-fit.com/about/)', Accept: 'text/html' },
      signal: AbortSignal.timeout(20_000),
    });
  } catch (error) {
    return { kind: 'error', detail: error instanceof Error ? `${error.name}: ${error.message}`.slice(0, 200) : 'fetch failed' };
  }
  if (response.status === 404 || response.status === 410) return { kind: 'missing', detail: `HTTP ${response.status}` };
  if (!response.ok) return { kind: 'error', detail: `HTTP ${response.status}` };
  // Shift_JIS のページでも、JSON-LD の価格・在庫・URL は ASCII なので1バイト1文字で読めば十分。
  // （Workers の TextDecoder が対応する文字コードに依存しないよう、自前で変換する）
  const html = bytesToLatin1(new Uint8Array(await response.arrayBuffer()));
  const offer = parseJsonLdOffer(html);
  if (offer) return { kind: 'found', offer };
  // 確認ページ（ボット対策）などに置き換えられた場合の手がかりとして、種類とタイトルを残す。
  const title = /<title[^>]*>([^<]{0,200})/i.exec(html)?.[1]?.replace(/[^ -~]/g, '?').trim().slice(0, 80) ?? '';
  return { kind: 'missing', detail: `no Product data (HTTP ${response.status}, ${response.headers.get('content-type') ?? '-'}, ${html.length} bytes${title ? `, title: ${title}` : ''})` };
}

export interface OfferDisplay {
  shopName: string;
  availability: Availability;
  /** 新しい価格だけを表示する。古い・不明なら null。 */
  price_jpy: number | null;
  /** 価格を確認した日時（表示用）。 */
  priceAt: string | null;
  /** 販売終了なら購入ボタンを出さない。 */
  purchasable: boolean;
  /** 購入ボタンのリンク先にするアフィリエイトリンク（無ければ登録済みの販売ページ）。 */
  affiliateUrl: string | null;
  /** アフィリエイトリンクと対で表示する表示数計測タグ。 */
  pvImgUrl: string | null;
  /** 商品画像（ASP の商品データが返したもの）。 */
  imageUrl: string | null;
  description: string | null;
  /** セール価格を表示しているか（通常価格より安く、セール期間中）。価格を赤字にする。 */
  onSale: boolean;
}

/** セール中か。通常価格がセール価格より高く、終了日時を過ぎていないときだけ。 */
export function isOnSale(price: number | null, regular: number | null | undefined, endsAt: string | null | undefined, now: Date): boolean {
  if (price === null || regular == null || regular <= price) return false;
  if (!endsAt) return true;
  const end = Date.parse(endsAt);
  return Number.isFinite(end) && now.getTime() < end;
}

const jstFormat = new Intl.DateTimeFormat('ja-JP', { timeZone: 'Asia/Tokyo', month: 'numeric', day: 'numeric', hour: 'numeric', minute: '2-digit' });

export function displayOffer(offer: Offer | null | undefined, now: Date = new Date()): OfferDisplay | null {
  if (!offer) return null;
  const successAt = offer.last_success_at ? new Date(offer.last_success_at) : null;
  const fresh = successAt !== null && now.getTime() - successAt.getTime() <= PRICE_FRESH_MS;
  const availability = offer.availability === 'discontinued' ? 'discontinued' : fresh ? offer.availability : 'unknown';
  const price_jpy = fresh && availability !== 'discontinued' ? offer.price_jpy : null;
  return {
    shopName: shops[offer.shop]?.name ?? offer.shop,
    availability,
    price_jpy,
    onSale: isOnSale(price_jpy, offer.regular_price_jpy, offer.sale_ends_at, now),
    priceAt: fresh && successAt ? `${jstFormat.format(successAt)}時点` : null,
    purchasable: availability !== 'discontinued',
    // リンクと計測タグは必ず対で使う（片方だけでは使わない）。
    affiliateUrl: offer.affiliate_url && offer.pv_img_url ? offer.affiliate_url : null,
    pvImgUrl: offer.affiliate_url && offer.pv_img_url ? offer.pv_img_url : null,
    imageUrl: offer.image_url,
    description: offer.description ?? null,
  };
}

/**
 * 複数の販売店があるとき、カードに出す1件を選ぶ。
 * 価格を表示できる販売店があれば、優先順位（直販サイト ＞ Amazon ＞ 楽天市場 ＞ Yahoo!ショッピング）の最上位
 * （同じ順位どうしは在庫あり・安い順）。
 * どこも価格を表示できなければ、在庫あり → 取り寄せ → 不明 → 在庫なし → 販売終了、同じ状態なら優先順位の順。
 * すべての販売店で販売終了のときだけ販売終了になる。
 */
export function primaryOffer(offers: readonly Offer[] | undefined, now: Date = new Date()): Offer | null {
  if (!offers || offers.length === 0) return null;
  const byState = (a: Offer, b: Offer) => {
    const da = displayOffer(a, now)!, db = displayOffer(b, now)!;
    return availabilityOrder[da.availability] - availabilityOrder[db.availability]
      || (da.price_jpy ?? Number.MAX_SAFE_INTEGER) - (db.price_jpy ?? Number.MAX_SAFE_INTEGER);
  };
  const priced = offers.filter(offer => displayOffer(offer, now)?.price_jpy != null);
  if (priced.length > 0) return [...priced].sort((a, b) => shopPriority(a.shop) - shopPriority(b.shop) || byState(a, b))[0] ?? null;
  return [...offers].sort((a, b) => byState(a, b) || shopPriority(a.shop) - shopPriority(b.shop))[0] ?? null;
}

/** 優先順位の順に並べた販売店の記録（画像を選ぶとき・価格を並べるときに使う）。 */
export function offersByPriority(offers: readonly Offer[]): Offer[] {
  return [...offers].sort((a, b) => shopPriority(a.shop) - shopPriority(b.shop));
}

export const availabilityLabels: Record<Availability, string> = {
  in_stock: '在庫あり',
  out_of_stock: '在庫なし',
  backorder: '取り寄せ・予約',
  discontinued: '販売終了',
  unknown: '在庫は購入先で確認',
};

const availabilityOrder: Record<Availability, number> = { in_stock: 0, backorder: 1, unknown: 2, out_of_stock: 3, discontinued: 4 };

/** 同じ区分の中で、在庫ありを先、在庫なしを後ろに並べる（元の順は保つ）。 */
export function sortByAvailability<T>(entries: readonly T[], availabilityOf: (entry: T) => Availability | undefined): T[] {
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => availabilityOrder[availabilityOf(a.entry) ?? 'unknown'] - availabilityOrder[availabilityOf(b.entry) ?? 'unknown'] || a.index - b.index)
    .map(({ entry }) => entry);
}
