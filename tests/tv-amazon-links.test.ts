import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { load } from 'cheerio';
import { parseTvAmazonLinks } from '../src/lib/tv-amazon-links';
import TvVisual from '../src/components/TvVisual.astro';
import type { Television } from '../src/lib/data';
import type { TvOffer } from '../src/lib/tv-offers';

const page = 'https://www.amazon.co.jp/dp/B0D1234567/';

describe('テレビの Amazon 商品ページ（data/tv-amazon-links.csv）', () => {
  it('登録済みのテレビと型番が一致する', () => {
    const tvs = new Map(readFileSync('data/televisions.csv', 'utf8').trim().split(/\r?\n/u).slice(1).map(line => line.split(',')).map(cells => [cells[0], cells[2]]));
    for (const row of parseTvAmazonLinks(readFileSync('data/tv-amazon-links.csv', 'utf8'))) {
      expect(tvs.get(row.television_id), row.television_id).toBe(row.model);
    }
  });

  it('形の違うURL・重複・見出し違いは読み込みで止める', () => {
    const header = 'television_id,model,amazon_url';
    expect(parseTvAmazonLinks(`${header}\nsony-a,A,${page}`)).toEqual([{ television_id: 'sony-a', model: 'A', amazon_url: page }]);
    expect(() => parseTvAmazonLinks(`${header}\nsony-a,A,https://www.amazon.co.jp/s?k=A`)).toThrow('URLの形');
    expect(() => parseTvAmazonLinks(`${header}\nsony-a,A,${page}\nsony-a,A,${page}`)).toThrow('重複');
    expect(() => parseTvAmazonLinks(`id,model,url\nsony-a,A,${page}`)).toThrow('ヘッダー');
  });
});

describe('型番ページの Amazon ボタン', () => {
  const tv: Television = { id: 'sony-a', manufacturer: 'SONY', model: 'A', screen_inches: 55, weight_kg: 17, vesa_width_mm: 300, vesa_height_mm: 300, source_url: null, release_date: null };
  const yahoo: TvOffer = { television_id: 'sony-a', item_url: 'https://store.shopping.yahoo.co.jp/s/a.html', image_url: 'https://item-shopping.c.yimg.jp/i/n/s_a', affiliate_url: 'https://ck.jp.ap.valuecommerce.com/servlet/referral?sid=1&pid=9&vc_url=x', pv_img_url: 'https://ad.jp.ap.valuecommerce.com/servlet/gifbanner?sid=1&pid=9', checked_at: '2026-12-10', last_success_at: '2026-12-10', last_error: null };
  const ids = { sid: '1', pid: '2', amazonPid: '3', rakutenPid: null };
  const render = async (props: Record<string, unknown>) => load(await (await AstroContainer.create()).renderToString(TvVisual, { props: { television: tv, offer: null, ...props } }));

  it('提携済みなら MyLink で包み、表示数計測タグと PR を1つだけ出す（画像は Yahoo!のまま）', async () => {
    const $ = await render({ offer: yahoo, amazonPage: page, directIds: ids });
    const link = $('[data-mall-link="amazon-tv"]');
    expect(link.attr('href')).toBe(`https://ck.jp.ap.valuecommerce.com/servlet/referral?sid=1&pid=3&vc_url=${encodeURIComponent(page)}`);
    expect(link.attr('rel')).toContain('sponsored');
    expect($('img.ad-pixel[src*="pid=3"]').length).toBe(1);
    expect($('.pr-label').length).toBe(1);
    expect($('[data-mall-link="yahoo-tv"] img').length).toBe(1);
  });

  it('画像が無いときは VESA の図に添える。未提携なら商品ページへ直接（PR なし）', async () => {
    const $ = await render({ amazonPage: page, directIds: null });
    expect($('.tv-visual-vesa [data-mall-link="amazon-tv"]').attr('href')).toBe(page);
    expect($('.pr-label').length).toBe(0);
  });

  it('未登録なら Amazon のボタンを出さない', async () => {
    const $ = await render({ offer: yahoo, amazonPage: null, directIds: ids });
    expect($('[data-mall-link="amazon-tv"]').length).toBe(0);
  });
});
