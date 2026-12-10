import { describe, expect, it, vi } from 'vitest';
import { throttleYahoo } from '../src/lib/yahoo-throttle';

const yahoo = 'https://shopping.yahooapis.jp/ShoppingWebService/V3/itemSearch?appid=APP';

function clock() {
  let t = 0;
  const waits: number[] = [];
  return { waits, now: () => t, sleep: async (ms: number) => { waits.push(ms); t += ms; } };
}

describe('Yahoo!ショッピングAPIの間引き', () => {
  it('Yahoo!への呼び出しどうしは間隔をあけ、ほかのホストは素通し', async () => {
    const c = clock();
    const base = vi.fn(async () => new Response('{}'));
    const fetcher = throttleYahoo(base as unknown as typeof fetch, { minIntervalMs: 1500, sleep: c.sleep, now: c.now });
    await fetcher(yahoo);
    await fetcher('https://direct.sanwa.co.jp/ItemPage/CR-LAST1');
    await fetcher(yahoo);
    expect(base).toHaveBeenCalledTimes(3);
    expect(c.waits).toEqual([1500]);
  });

  it('429 は Retry-After（無ければ指数的に）待ってやり直し、回数を超えたらそのまま返す', async () => {
    const c = clock();
    const responses = [
      new Response('', { status: 429, headers: { 'Retry-After': '3' } }),
      new Response('', { status: 429 }),
      new Response('{}', { status: 200 }),
    ];
    const base = vi.fn(async () => responses.shift()!);
    const fetcher = throttleYahoo(base as unknown as typeof fetch, { minIntervalMs: 1000, backoffMs: 5000, sleep: c.sleep, now: c.now });
    expect((await fetcher(yahoo)).status).toBe(200);
    expect(c.waits).toEqual([3000, 10000]);

    const always = vi.fn(async () => new Response('', { status: 429 }));
    const limited = throttleYahoo(always as unknown as typeof fetch, { retries: 2, sleep: c.sleep, now: c.now });
    expect((await limited(yahoo)).status).toBe(429);
    expect(always).toHaveBeenCalledTimes(3);
  });

  it('404 などはやり直さない', async () => {
    const c = clock();
    const base = vi.fn(async () => new Response('', { status: 400 }));
    const fetcher = throttleYahoo(base as unknown as typeof fetch, { sleep: c.sleep, now: c.now });
    expect((await fetcher(yahoo)).status).toBe(400);
    expect(base).toHaveBeenCalledTimes(1);
  });
});
