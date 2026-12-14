import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { loadCatalog } from '../src/lib/csv';
import { isJan, janFor, mallPagesFor, parseStandCodes } from '../src/lib/mall-links';
import { indexShopLinks, parseShopLinks, shopPage, shopPagesFor } from '../src/lib/shop-links';
import { tvMallPage } from '../src/lib/tv-mall-links';

const header = 'item_type,item_id,label,shop,url';
const amazon = 'https://www.amazon.co.jp/dp/B0D1234567/';
const rakuten = 'https://item.rakuten.co.jp/jism/4548736154196/';

describe('モール・店舗の商品ページ（data/shop-links.csv）', () => {
  const catalog = loadCatalog();
  const stands = new Map(catalog.stands.map(stand => [stand.id, stand.sku]));
  const tvs = new Map(catalog.televisions.map(tv => [tv.id, tv.model]));

  it('登録済みのスタンド・テレビと品番・型番が一致し、重複がない', () => {
    const rows = parseShopLinks(readFileSync('data/shop-links.csv', 'utf8'));
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) expect((row.item_type === 'stand' ? stands : tvs).get(row.item_id), `${row.item_type}:${row.item_id}`).toBe(row.label);
  });

  it('スタンドの各モールとテレビの Amazon・楽天市場を引ける。未登録は null', () => {
    expect(mallPagesFor('sanwa-cr-last1')).toEqual({
      amazon: 'https://www.amazon.co.jp/dp/B0013Z58I0/',
      rakuten: 'https://item.rakuten.co.jp/sanwadirect/cr-last1/',
      yahoo: 'https://store.shopping.yahoo.co.jp/sanwadirect/cr-last1.html',
    });
    expect(mallPagesFor('not-registered')).toBeNull();
    expect(tvMallPage('amazon', 'hisense-100e7r')).toBe('https://www.amazon.co.jp/dp/B0F73F5DN7/');
    expect(tvMallPage('rakuten', 'sony-k-98xr50')).toBe('https://item.rakuten.co.jp/biccamera/4548736167148/');
    expect(tvMallPage('amazon', 'not-registered')).toBeNull();
  });

  it('同じ ID でもスタンドとテレビは別に引く', () => {
    const index = indexShopLinks(parseShopLinks(`${header}\nstand,a,A,amazon,${amazon}\ntv,a,A,rakuten,${rakuten}`));
    expect(shopPagesFor('stand', 'a', index)).toEqual({ amazon });
    expect(shopPage('tv', 'a', 'rakuten', index)).toBe(rakuten);
    expect(shopPage('tv', 'a', 'amazon', index)).toBeNull();
  });

  it('形の違うURL・未知の店舗・重複・見出し違いは読み込みで止める', () => {
    expect(() => parseShopLinks(`${header}\nstand,a,A,amazon,https://www.amazon.co.jp/s?k=A`)).toThrow('URLの形');
    expect(() => parseShopLinks(`${header}\nstand,a,A,rakuten,http://item.rakuten.co.jp/x/y/`)).toThrow('URLの形');
    expect(() => parseShopLinks(`${header}\ntv,a,A,rakuten,${amazon}`)).toThrow('URLの形');
    expect(() => parseShopLinks(`${header}\nstand,a,A,kakaku,${amazon}`)).toThrow('shop');
    expect(() => parseShopLinks(`${header}\nmonitor,a,A,amazon,${amazon}`)).toThrow('item_type');
    expect(() => parseShopLinks(`${header}\ntv,a,A,yahoo,https://store.shopping.yahoo.co.jp/s/a.html`)).toThrow('登録できません');
    expect(() => parseShopLinks(`${header}\nstand,a,A,amazon,${amazon}\nstand,a,A,amazon,${amazon}`)).toThrow('重複');
    expect(() => parseShopLinks(`id,sku\na,A`)).toThrow('ヘッダー');
  });
});

describe('スタンドの JAN コード（data/stand-codes.csv）', () => {
  it('JAN コードはチェックディジットまで合うものだけ。ハヤミ工産の製品は全件に JAN がある', () => {
    expect(isJan('4991829128036')).toBe(true);
    expect(isJan('4991829128037')).toBe(false);
    expect(isJan('499182912803')).toBe(false);
    expect(janFor('hayami-mh-453b')).toBe('4991829128036');
    expect(janFor('not-registered')).toBeNull();
    for (const stand of loadCatalog().stands.filter(item => !item.product_url)) expect(janFor(stand.id), stand.id).not.toBeNull();
  });

  it('登録済みのスタンドと品番が一致する。不正な JAN・重複は止める', () => {
    const stands = new Map(loadCatalog().stands.map(stand => [stand.id, stand.sku]));
    for (const row of parseStandCodes(readFileSync('data/stand-codes.csv', 'utf8'))) expect(stands.get(row.stand_id), row.stand_id).toBe(row.sku);
    const codeHeader = 'stand_id,sku,jan';
    expect(() => parseStandCodes(`${codeHeader}\na,A,4991829128037`)).toThrow('JAN');
    expect(() => parseStandCodes(`${codeHeader}\na,A,4991829128036\na,A,4991829128036`)).toThrow('重複');
  });
});
