import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { load } from 'cheerio';
import { parseTvMallLinks } from '../src/lib/tv-mall-links';
import TvVisual from '../src/components/TvVisual.astro';
import type { Television } from '../src/lib/data';
import type { TvOffer } from '../src/lib/tv-offers';

const page = 'https://www.amazon.co.jp/dp/B0D1234567/';
const rakuten = 'https://item.rakuten.co.jp/jism/4548736154196/';

describe('テレビのモールの商品ページ（data/tv-amazon-links.csv・data/tv-rakuten-links.csv）', () => {
  const tvs = new Map(readFileSync('data/televisions.csv', 'utf8').trim().split(/\r?\n/u).slice(1).map(line => line.split(',')).map(cells => [cells[0], cells[2]]));

  for (const [mall, file] of [['amazon', 'data/tv-amazon-links.csv'], ['rakuten', 'data/tv-rakuten-links.csv']] as const) {
    it(`${file} は登録済みのテレビと型番が一致する`, () => {
      for (const row of parseTvMallLinks(readFileSync(file, 'utf8'), mall)) {
        expect(tvs.get(row.television_id), row.television_id).toBe(row.model);
      }
    });
  }

  it('形の違うURL・重複・見出し違いは読み込みで止める', () => {
    const header = 'television_id,model,amazon_url';
    expect(parseTvMallLinks(`${header}\nsony-a,A,${page}`, 'amazon')).toEqual([{ television_id: 'sony-a', model: 'A', url: page }]);
    expect(() => parseTvMallLinks(`${header}\nsony-a,A,https://www.amazon.co.jp/s?k=A`, 'amazon')).toThrow('URLの形');
    expect(() => parseTvMallLinks(`${header}\nsony-a,A,${page}\nsony-a,A,${page}`, 'amazon')).toThrow('重複');
    expect(() => parseTvMallLinks(`id,model,url\nsony-a,A,${page}`, 'amazon')).toThrow('ヘッダー');
    const rakutenHeader = 'television_id,model,rakuten_url';
    expect(parseTvMallLinks(`${rakutenHeader}\nsony-a,A,${rakuten}`, 'rakuten')).toEqual([{ television_id: 'sony-a', model: 'A', url: rakuten }]);
    // 検索結果・別ホスト・Amazon の URL は楽天の行に入れられない。
    for (const url of ['https://search.rakuten.co.jp/search/mall/A/', 'https://item.rakuten.co.jp/jism/a?x=1', page]) {
      expect(() => parseTvMallLinks(`${rakutenHeader}\nsony-a,A,${url}`, 'rakuten')).toThrow('URLの形');
    }
  });
});

describe('型番ページの Amazon・楽天市場のボタン', () => {
  const tv: Television = { id: 'sony-a', manufacturer: 'SONY', model: 'A', screen_inches: 55, weight_kg: 17, vesa_width_mm: 300, vesa_height_mm: 300, source_url: null, release_date: null };
  const yahoo: TvOffer = { television_id: 'sony-a', item_url: 'https://store.shopping.yahoo.co.jp/s/a.html', image_url: 'https://item-shopping.c.yimg.jp/i/n/s_a', affiliate_url: 'https://ck.jp.ap.valuecommerce.com/servlet/referral?sid=1&pid=9&vc_url=x', pv_img_url: 'https://ad.jp.ap.valuecommerce.com/servlet/gifbanner?sid=1&pid=9', checked_at: '2026-12-10', last_success_at: '2026-12-10', last_error: null };
  const ids = { sid: '1', pid: '2', amazonPid: '3', rakutenPid: '4' };
  const render = async (props: Record<string, unknown>) => load(await (await AstroContainer.create()).renderToString(TvVisual, { props: { television: tv, offer: null, amazonPage: null, rakutenPage: null, ...props } }));

  it('提携済みなら MyLink で包み、表示数計測タグと PR を1つだけ出す（画像は Yahoo!のまま）', async () => {
    const $ = await render({ offer: yahoo, amazonPage: page, directIds: ids });
    const link = $('[data-mall-link="amazon-tv"]');
    expect(link.attr('href')).toBe(`https://ck.jp.ap.valuecommerce.com/servlet/referral?sid=1&pid=3&vc_url=${encodeURIComponent(page)}`);
    expect(link.attr('rel')).toContain('sponsored');
    expect($('img.ad-pixel[src*="pid=3"]').length).toBe(1);
    expect($('.pr-label').length).toBe(1);
    expect($('[data-mall-link="yahoo-tv"] img').length).toBe(1);
  });

  it('楽天市場も同じ形で並べ、PR は最後のリンクの右に1つだけ', async () => {
    const $ = await render({ offer: yahoo, amazonPage: page, rakutenPage: rakuten, directIds: ids });
    const link = $('[data-mall-link="rakuten-tv"]');
    expect(link.text()).toContain('このテレビを 楽天市場 で見る');
    expect(link.attr('href')).toBe(`https://ck.jp.ap.valuecommerce.com/servlet/referral?sid=1&pid=4&vc_url=${encodeURIComponent(rakuten)}`);
    expect(link.attr('rel')).toContain('sponsored');
    expect($('img.ad-pixel[src*="pid=4"]').length).toBe(1);
    expect($('.pr-label').length).toBe(1);
    expect(link.closest('.tv-visual-buy').find('.pr-label').length).toBe(1);
  });

  it('画像が無いときは VESA の図に添える。未提携なら商品ページへ直接（PR なし）', async () => {
    const $ = await render({ amazonPage: page, rakutenPage: rakuten, directIds: null });
    expect($('.tv-visual-vesa [data-mall-link="amazon-tv"]').attr('href')).toBe(page);
    expect($('.tv-visual-vesa [data-mall-link="rakuten-tv"]').attr('href')).toBe(rakuten);
    expect($('.pr-label').length).toBe(0);
  });

  it('未登録なら Amazon・楽天市場のボタンを出さない', async () => {
    const $ = await render({ offer: yahoo, directIds: ids });
    expect($('[data-mall-link="amazon-tv"], [data-mall-link="rakuten-tv"]').length).toBe(0);
    expect($('.pr-label').length).toBe(1);
  });
});
