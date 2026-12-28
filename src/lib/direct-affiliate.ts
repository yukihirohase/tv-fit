import { vcAffiliate } from './yahoo-shopping';

/**
 * 直販サイト（サンワダイレクト）のアフィリエイトリンク（バリューコマースの MyLink と同じ形）。
 * 商品APIに商品が載っていない（価格・在庫が取れない）ときも、提携済みならアフィリエイトリンクにする。
 *
 * - sid（サイトID）はシークレット SANWA_VC_SID、無ければ YAHOO_VC_SID（どちらも同じサイトのID）。
 * - pid（広告ID）はシークレット SANWA_VC_PID（MyLink のコードの pid=）。
 * - 未設定なら null（直販ボタンは商品ページへ直接リンクする）。
 *
 * 楽天市場（バリューコマース経由で提携、2026-12-10）も同じ形で商品ページを包む。
 * - pid はシークレット RAKUTEN_VC_PID（MyLink のコードの pid=）。sid は上と同じ。
 * - Yahoo!ショッピングは、商品検索APIで商品が取れなかったとき（登録済みの商品ページへ直接リンクするとき）も
 *   同じ形で包む。sid・pid は商品検索APIと同じ YAHOO_VC_SID・YAHOO_VC_PID（sid は無ければ上と同じ）。
 * - 未設定のモールは、商品ページへ直接リンクする（「PR」なし）。
 *
 * Amazon は Amazon アソシエイト（2026-12-26 にバリューコマース経由から切り替え）。商品ページのURLに
 * トラッキングID（tag=）を付けて直接リンクする。中間サイトを経由しない・表示数計測タグは無い。
 */
export const SANWA_DIRECT_HOST = 'direct.sanwa.co.jp';

/** Amazon アソシエイトのトラッキングID。リンクのURLに出る公開の値なので、シークレットにはしない。 */
export const AMAZON_ASSOCIATE_TAG = 'tvfit-22';

/** アフィリエイトリンクと、対で出す表示数計測タグ（Amazon アソシエイトには無いので null）。 */
export interface AffiliateLink { affiliate_url: string; pv_img_url: string | null }

/** pid はサンワダイレクト用（未設定なら空文字）。rakutenPid・yahooPid はモール用。 */
export interface VcIds { sid: string; pid: string; rakutenPid?: string | null; yahooSid?: string | null; yahooPid?: string | null }

export function directAffiliateIds(env: Record<string, unknown>): VcIds | null {
  const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : null;
  const sid = text(env.SANWA_VC_SID) ?? text(env.YAHOO_VC_SID);
  const pid = text(env.SANWA_VC_PID);
  const rakutenPid = text(env.RAKUTEN_VC_PID);
  const yahooSid = text(env.YAHOO_VC_SID);
  const yahooPid = text(env.YAHOO_VC_PID);
  if (!sid || !(pid || rakutenPid || yahooPid)) return null;
  return yahooPid ? { sid, pid: pid ?? '', rakutenPid, yahooSid, yahooPid } : { sid, pid: pid ?? '', rakutenPid };
}

const mallHosts = { amazon: 'www.amazon.co.jp', rakuten: 'item.rakuten.co.jp', yahoo: 'store.shopping.yahoo.co.jp' } as const;
const isMall = (value: string): value is keyof typeof mallHosts => Object.hasOwn(mallHosts, value);

/**
 * Amazon・楽天市場・Yahoo!ショッピングの商品ページを、提携済みならアフィリエイトリンクにする。未提携・未設定なら null。
 * Amazon はバリューコマースのID（ids）に関係なく、アソシエイトの直接リンクにする。
 */
export function mallMyLink(mall: string, pageUrl: string, ids: VcIds | null | undefined): AffiliateLink | null {
  if (!isMall(mall)) return null;
  let url: URL;
  try {
    url = new URL(pageUrl);
    if (url.protocol !== 'https:' || url.hostname !== mallHosts[mall]) return null;
  } catch { return null; }
  if (mall === 'amazon') {
    url.searchParams.set('tag', AMAZON_ASSOCIATE_TAG);
    return { affiliate_url: url.href, pv_img_url: null };
  }
  if (!ids) return null;
  if (mall === 'yahoo') return vcAffiliate(pageUrl, ids.yahooSid ?? ids.sid, ids.yahooPid);
  return vcAffiliate(pageUrl, ids.sid, ids.rakutenPid);
}

/** サンワダイレクトの商品ページなら、アフィリエイトリンクと表示数計測タグを返す。 */
export function directMyLink(productUrl: string | null | undefined, ids: VcIds | null | undefined): { affiliate_url: string; pv_img_url: string } | null {
  if (!productUrl || !ids) return null;
  try {
    const url = new URL(productUrl);
    if (url.protocol !== 'https:' || url.hostname !== SANWA_DIRECT_HOST) return null;
  } catch { return null; }
  return vcAffiliate(productUrl, ids.sid, ids.pid);
}

let cache: VcIds | null | undefined;

/** 公開ページ用。読めなければ null（直販ボタンは商品ページへ直接リンクする）。 */
export async function getDirectAffiliateIds(): Promise<VcIds | null> {
  if (cache !== undefined) return cache;
  try {
    // @ts-expect-error cloudflare:workers is resolved by the Cloudflare adapter.
    const { env } = await import('cloudflare:workers');
    cache = directAffiliateIds(env as Record<string, unknown>);
  } catch {
    cache = null;
  }
  return cache;
}
