import { describe, expect, it, vi } from 'vitest';
import { matchRakutenHit, observeRakuten, pickLowestRakutenHit, rakutenHitOffer, rakutenItemCode, type RakutenHit } from '../src/lib/rakuten-shopping';
import { runOfferCheck } from '../src/lib/offer-check';
import type { OfferDatabase } from '../src/lib/offer-store';

const page = 'https://item.rakuten.co.jp/hayamistore/mh-453b/';
// 公式リファレンス（formatVersion=2）の項目名どおりの1件。
const hit = (shop: string, price: number, availability: number, overrides: Partial<RakutenHit> = {}): RakutenHit => ({
  itemName: 'ハヤミ工産 テレビスタンド MH-453B ブラック',
  itemPrice: price,
  itemUrl: `https://item.rakuten.co.jp/${shop}/mh-453b/?rafcid=x`,
  itemCode: `${shop}:mh-453b`,
  availability,
  mediumImageUrls: [`https://thumbnail.image.rakuten.co.jp/@0_mall/${shop}/cabinet/mh-453b.jpg?_ex=128x128`],
  ...overrides,
});
const json = (body: unknown, status = 200) => vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })) as unknown as typeof fetch & ReturnType<typeof vi.fn>;
const credentials = { appId: 'APP', accessKey: 'KEY' };

describe('楽天市場商品検索API', () => {
  it('商品ページURLから「ショップ:商品管理番号」を作る', () => {
    expect(rakutenItemCode(page)).toBe('hayamistore:mh-453b');
    expect(rakutenItemCode('https://www.rakuten.co.jp/hayamistore/')).toBeNull();
    expect(rakutenItemCode('not a url')).toBeNull();
  });

  it('価格・在庫・画像（600px）を取り出す', () => {
    expect(rakutenHitOffer(hit('a', 9800, 1))).toEqual({
      price_jpy: 9800, availability: 'in_stock', mpn: null, affiliate_url: null, pv_img_url: null,
      image_url: 'https://thumbnail.image.rakuten.co.jp/@0_mall/a/cabinet/mh-453b.jpg?_ex=600x600',
    });
    expect(rakutenHitOffer(hit('a', 9800, 0)).availability).toBe('out_of_stock');
    expect(rakutenHitOffer(hit('a', 0, 1)).price_jpy).toBeNull();
  });

  it('登録済みの商品は商品管理番号の完全一致だけを使う', () => {
    const other = hit('other', 5000, 1);
    const registered = hit('hayamistore', 9800, 1);
    expect(matchRakutenHit([other, registered], 'hayamistore:mh-453b')).toBe(registered);
    expect(matchRakutenHit([other], 'hayamistore:mh-453b')).toBeNull();
  });

  it('JAN の検索結果は、商品名に型番を含む出品のうち在庫ありで最安。在庫ありが無ければ最安', () => {
    const similar = hit('d', 5000, 1, { itemName: 'テレビスタンド MH-453W' });
    expect(pickLowestRakutenHit([hit('a', 9000, 0), hit('b', 9800, 1), hit('c', 9500, 1), similar], 'MH-453B')?.itemCode).toBe('c:mh-453b');
    expect(pickLowestRakutenHit([hit('a', 9000, 0), hit('b', 9800, 0)], 'MH-453B')?.itemCode).toBe('a:mh-453b');
    expect(pickLowestRakutenHit([similar], 'MH-453B')).toBeNull();
  });

  it('登録済みの商品ページは商品管理番号で検索し、その商品ページを返す', async () => {
    const fetcher = json({ Items: [hit('hayamistore', 9800, 1)] });
    const result = await observeRakuten({ sku: 'MH-453B', pageUrl: page, jan: null }, credentials, fetcher);
    expect(result).toMatchObject({ url: page, observation: { kind: 'found', offer: { price_jpy: 9800, availability: 'in_stock' } } });
    const [url, init] = fetcher.mock.calls[0]!;
    expect(Object.fromEntries(new URL(url as string).searchParams)).toMatchObject({ applicationId: 'APP', accessKey: 'KEY', itemCode: 'hayamistore:mh-453b', formatVersion: '2' });
    expect((init as RequestInit).headers).toMatchObject({ Referer: 'https://tv-fit.com/', Origin: 'https://tv-fit.com' });
  });

  it('JAN で検索し、選んだ出品の商品ページを返す。見つからない・失敗は一時的なエラー', async () => {
    const fetcher = json({ Items: [hit('b', 9800, 1), hit('c', 9500, 1)] });
    const result = await observeRakuten({ sku: 'MH-453B', pageUrl: null, jan: '4991829128041' }, credentials, fetcher);
    expect(result).toMatchObject({ url: 'https://item.rakuten.co.jp/c/mh-453b/', observation: { kind: 'found', offer: { price_jpy: 9500 } } });
    expect(Object.fromEntries(new URL(fetcher.mock.calls[0]![0] as string).searchParams)).toMatchObject({ keyword: '4991829128041', sort: '+itemPrice' });
    expect((await observeRakuten({ sku: 'MH-453B', pageUrl: null, jan: '4991829128041' }, credentials, json({ Items: [] }))).observation.kind).toBe('error');
    expect((await observeRakuten({ sku: 'MH-453B', pageUrl: page, jan: null }, credentials, json({ error: 'wrong_parameter', error_description: 'specify valid applicationId' }, 400))).observation)
      .toEqual({ kind: 'error', detail: '楽天API HTTP 400 wrong_parameter: specify valid applicationId' });
  });

  it('定期チェックは、楽天の認証情報があるときだけ楽天市場を確認する', async () => {
    const saved: unknown[][] = [];
    const db: OfferDatabase = {
      prepare(query: string) {
        const statement = {
          bind(...values: unknown[]) { if (query.startsWith('INSERT')) saved.push(values); return statement; },
          async run() { return undefined; },
          async all<T>() { return { results: [] as T[] }; },
        };
        return statement;
      },
    };
    const fetcher = json({ Items: [hit('hayamistore', 9800, 1)] });
    const stands = [{ id: 'hayami-mh-453b', sku: 'MH-453B', product_url: null }];
    const options = { db, stands, fetcher, sleep: async () => {}, janOf: () => null, rakutenPageOf: () => page };
    const result = await runOfferCheck({ ...options, rakuten: credentials });
    expect(result).toMatchObject({ checked: 1, found: 1 });
    expect(saved[0]!.slice(0, 3)).toEqual(['hayami-mh-453b', 'rakuten', page]);
    expect((await runOfferCheck(options)).checked).toBe(0);
  });
});
