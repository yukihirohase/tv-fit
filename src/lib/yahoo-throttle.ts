/**
 * Yahoo!ショッピングAPI（shopping.yahooapis.jp）への呼び出しを、1回の定期チェックの中でまとめて間引く。
 *
 * 販売情報のチェック・売れ筋順・テレビ本体の画像は同じアプリケーションIDで続けて呼ぶため、
 * それぞれの間隔だけでは合計の頻度が上がり、HTTP 429（アクセス集中）が出ていた（2026-12-10 時点で 42件）。
 * - 直前の Yahoo!への呼び出しから minIntervalMs あける（ほかのホストへの呼び出しは素通し）。
 * - 429 と 503 は Retry-After（秒、無ければ backoffMs × 2^n）だけ待って、最大 retries 回やり直す。
 */
export const YAHOO_API_HOST = 'shopping.yahooapis.jp';

export interface YahooThrottleOptions {
  minIntervalMs?: number;
  retries?: number;
  backoffMs?: number;
  maxWaitMs?: number;
  timeoutMs?: number;
  sleep?: (ms: number) => Promise<void>;
  now?: () => number;
}

const RETRY_STATUSES = new Set([429, 503]);

function retryAfterMs(response: Response): number | null {
  const value = response.headers.get('Retry-After');
  if (!value) return null;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return seconds * 1000;
  const at = Date.parse(value);
  return Number.isNaN(at) ? null : Math.max(0, at - Date.now());
}

function isYahooApi(input: RequestInfo | URL): boolean {
  try {
    const href = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    return new URL(href).hostname === YAHOO_API_HOST;
  } catch { return false; }
}

export function throttleYahoo(fetcher: typeof fetch = fetch, options: YahooThrottleOptions = {}): typeof fetch {
  const { minIntervalMs = 1500, retries = 2, backoffMs = 5000, maxWaitMs = 30_000, timeoutMs = 20_000 } = options;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms)));
  const now = options.now ?? Date.now;
  let last = Number.NEGATIVE_INFINITY;
  // 同時に呼ばれても順番に間隔をあける。
  let queue: Promise<unknown> = Promise.resolve();
  const wait = async () => {
    const gap = last + minIntervalMs - now();
    if (gap > 0) await sleep(gap);
    last = now();
  };
  const call = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    for (let attempt = 0; ; attempt += 1) {
      await wait();
      // 呼び出し側の timeout は待ち時間で切れるため、1回ごとに付け直す。
      const response = await fetcher(input, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if (!RETRY_STATUSES.has(response.status) || attempt >= retries) return response;
      const delay = Math.min(maxWaitMs, retryAfterMs(response) ?? backoffMs * 2 ** attempt);
      await response.body?.cancel().catch(() => {});
      await sleep(delay);
    }
  };
  return ((input: RequestInfo | URL, init?: RequestInit) => {
    if (!isYahooApi(input)) return fetcher(input, init);
    const result = queue.then(() => call(input, init));
    queue = result.catch(() => {});
    return result;
  }) as typeof fetch;
}
