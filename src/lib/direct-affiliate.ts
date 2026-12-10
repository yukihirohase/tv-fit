import { vcAffiliate } from './yahoo-shopping';

/**
 * 直販サイト（サンワダイレクト）のアフィリエイトリンク（バリューコマースの MyLink と同じ形）。
 * 商品APIに商品が載っていない（価格・在庫が取れない）ときも、提携済みならアフィリエイトリンクにする。
 *
 * - sid（サイトID）はシークレット SANWA_VC_SID、無ければ YAHOO_VC_SID（どちらも同じサイトのID）。
 * - pid（広告ID）はシークレット SANWA_VC_PID（MyLink のコードの pid=）。
 * - 未設定なら null（直販ボタンは商品ページへ直接リンクする）。
 *
 * Amazon・楽天市場（バリューコマース経由で提携、2026-12-10）も同じ形で商品ページを包む。
 * - pid はシークレット AMAZON_VC_PID・RAKUTEN_VC_PID（それぞれの MyLink のコードの pid=）。sid は上と同じ。
 * - 未設定のモールは、商品ページへ直接リンクする（「PR」なし）。
 */
export const SANWA_DIRECT_HOST = 'direct.sanwa.co.jp';

/** pid はサンワダイレクト用（未設定なら空文字）。amazonPid・rakutenPid はモール用。 */
export interface VcIds { sid: string; pid: string; amazonPid?: string | null; rakutenPid?: string | null }

export function directAffiliateIds(env: Record<string, unknown>): VcIds | null {
  const text = (value: unknown) => typeof value === 'string' && value.trim() ? value.trim() : null;
  const sid = text(env.SANWA_VC_SID) ?? text(env.YAHOO_VC_SID);
  const pid = text(env.SANWA_VC_PID);
  const amazonPid = text(env.AMAZON_VC_PID);
  const rakutenPid = text(env.RAKUTEN_VC_PID);
  return sid && (pid || amazonPid || rakutenPid) ? { sid, pid: pid ?? '', amazonPid, rakutenPid } : null;
}

const mallHosts = { amazon: 'www.amazon.co.jp', rakuten: 'item.rakuten.co.jp' } as const;

/** Amazon・楽天市場の商品ページを、提携済みならアフィリエイトリンクにする。未提携・未設定なら null。 */
export function mallMyLink(mall: string, pageUrl: string, ids: VcIds | null | undefined): { affiliate_url: string; pv_img_url: string } | null {
  if (!ids || (mall !== 'amazon' && mall !== 'rakuten')) return null;
  try {
    const url = new URL(pageUrl);
    if (url.protocol !== 'https:' || url.hostname !== mallHosts[mall]) return null;
  } catch { return null; }
  return vcAffiliate(pageUrl, ids.sid, mall === 'amazon' ? ids.amazonPid : ids.rakutenPid);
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
