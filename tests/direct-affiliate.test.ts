import { standSpec } from '../src/lib/stand-specs';
import { describe, expect, it } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { load } from 'cheerio';
import ProductCard from '../src/components/ProductCard.astro';
import { directAffiliateIds, directMyLink, mallMyLink } from '../src/lib/direct-affiliate';
import type { Stand, Television } from '../src/lib/data';
import type { Offer } from '../src/lib/offers';

const ids = { sid: '3789293', pid: '892758843' };
const productUrl = 'https://direct.sanwa.co.jp/ItemPage/CR-LAST1';

describe('直販サイトの MyLink 形式のアフィリエイトリンク', () => {
  it('サンワダイレクトの商品ページだけを、MyLink と同じ形で包む', () => {
    expect(directMyLink(productUrl, ids)).toEqual({
      affiliate_url: 'https://ck.jp.ap.valuecommerce.com/servlet/referral?sid=3789293&pid=892758843&vc_url=https%3A%2F%2Fdirect.sanwa.co.jp%2FItemPage%2FCR-LAST1',
      pv_img_url: 'https://ad.jp.ap.valuecommerce.com/servlet/gifbanner?sid=3789293&pid=892758843',
    });
    expect(directMyLink('https://example.com/item', ids)).toBeNull();
    expect(directMyLink(productUrl, null)).toBeNull();
    expect(directMyLink(productUrl, { sid: '3789293', pid: 'abc' })).toBeNull();
  });

  it('sid は SANWA_VC_SID、無ければ YAHOO_VC_SID。pid が無ければ使わない', () => {
    expect(directAffiliateIds({ YAHOO_VC_SID: '1', SANWA_VC_PID: '2' })).toEqual({ sid: '1', pid: '2', amazonPid: null, rakutenPid: null });
    expect(directAffiliateIds({ SANWA_VC_SID: '3', YAHOO_VC_SID: '1', SANWA_VC_PID: '2' })).toMatchObject({ sid: '3', pid: '2' });
    expect(directAffiliateIds({ YAHOO_VC_SID: '1' })).toBeNull();
    // Amazon・楽天の pid だけでも使う。直販サイトはアフィリエイトにしない
    const mallOnly = directAffiliateIds({ YAHOO_VC_SID: '1', AMAZON_VC_PID: '5', RAKUTEN_VC_PID: '6' })!;
    expect(mallOnly).toEqual({ sid: '1', pid: '', amazonPid: '5', rakutenPid: '6' });
    expect(directMyLink(productUrl, mallOnly)).toBeNull();
  });

  it('Amazon・楽天市場の商品ページを、それぞれの pid で包む。ほかのURL・未設定は包まない', () => {
    const mallIds = { sid: '1', pid: '', amazonPid: '5', rakutenPid: '6' };
    const amazon = 'https://www.amazon.co.jp/dp/B0013Z58I0/';
    const rakuten = 'https://item.rakuten.co.jp/sanwadirect/cr-last1/';
    expect(mallMyLink('amazon', amazon, mallIds)).toEqual({
      affiliate_url: `https://ck.jp.ap.valuecommerce.com/servlet/referral?sid=1&pid=5&vc_url=${encodeURIComponent(amazon)}`,
      pv_img_url: 'https://ad.jp.ap.valuecommerce.com/servlet/gifbanner?sid=1&pid=5',
    });
    expect(mallMyLink('rakuten', rakuten, mallIds)?.affiliate_url).toContain('pid=6');
    expect(mallMyLink('amazon', rakuten, mallIds)).toBeNull();
    expect(mallMyLink('yahoo', amazon, mallIds)).toBeNull();
    expect(mallMyLink('amazon', amazon, { sid: '1', pid: '2' })).toBeNull();
    expect(mallMyLink('amazon', amazon, null)).toBeNull();
  });

  it('Yahoo!ショッピングの商品ページを YAHOO_VC_SID・YAHOO_VC_PID で包む（商品検索APIで取れなかったときの登録済みページ）', () => {
    const ids = directAffiliateIds({ SANWA_VC_SID: '3', YAHOO_VC_SID: '1', SANWA_VC_PID: '2', YAHOO_VC_PID: '7' })!;
    expect(ids).toMatchObject({ sid: '3', yahooSid: '1', yahooPid: '7' });
    const yahoo = 'https://store.shopping.yahoo.co.jp/sanwadirect/cr-last1.html';
    expect(mallMyLink('yahoo', yahoo, ids)).toEqual({
      affiliate_url: `https://ck.jp.ap.valuecommerce.com/servlet/referral?sid=1&pid=7&vc_url=${encodeURIComponent(yahoo)}`,
      pv_img_url: 'https://ad.jp.ap.valuecommerce.com/servlet/gifbanner?sid=1&pid=7',
    });
    // Yahoo!の pid だけでも使う
    expect(directAffiliateIds({ YAHOO_VC_SID: '1', YAHOO_VC_PID: '7' })).toMatchObject({ sid: '1', pid: '', yahooPid: '7' });
    expect(mallMyLink('yahoo', 'https://item.rakuten.co.jp/sanwadirect/cr-last1/', ids)).toBeNull();
    expect(mallMyLink('yahoo', yahoo, { sid: '1', pid: '2' })).toBeNull();
  });

  const television: Television = { id: 'tv', manufacturer: 'SONY', model: 'KJ-1', screen_inches: 50, weight_kg: 12, vesa_width_mm: 300, vesa_height_mm: 300, source_url: null, release_date: null };
  const stand: Stand = { id: 'sanwa-cr-last1', manufacturer: 'サンワサプライ', sku: 'CR-LAST1', stand_type: 'floor', max_weight_kg: 30, vesa_patterns: [{ width: 300, height: 300 }], source_url: 'https://www.sanwa.co.jp/product/syohin?code=CR-LAST1', product_url: productUrl };

  it('商品APIで取れていなくても、直販ボタンをアフィリエイトリンクにして PR と計測タグを出す', async () => {
    const container = await AstroContainer.create();
    const $ = load(await container.renderToString(ProductCard, { props: { television, stand, compatibility: null, directIds: ids } }));
    expect($('[data-affiliate-link]').attr('href')).toBe(directMyLink(productUrl, ids)!.affiliate_url);
    expect($('.purchase-row .pr-label').length).toBe(1);
    expect($('.purchase-row .ad-pixel').attr('src')).toBe(directMyLink(productUrl, ids)!.pv_img_url);
    const plain = load(await container.renderToString(ProductCard, { props: { television, stand, compatibility: null } }));
    expect(plain('[data-affiliate-link]').attr('href')).toBe(productUrl);
    expect(plain('.purchase-row .pr-label').length).toBe(0);
  });

  it('Amazon・楽天市場のボタンを提携済みならアフィリエイトリンクにし、計測タグと PR を出す', async () => {
    const container = await AstroContainer.create();
    const mallIds = { sid: '1', pid: '', amazonPid: '5', rakutenPid: '6' };
    const $ = load(await container.renderToString(ProductCard, { props: { television, stand, compatibility: null, directIds: mallIds } }));
    expect($('[data-mall-link="amazon"]').attr('href')).toMatch(/^https:\/\/ck\.jp\.ap\.valuecommerce\.com\/servlet\/referral\?sid=1&pid=5&vc_url=/);
    expect($('[data-mall-link="amazon"]').attr('rel')).toContain('sponsored');
    expect($('[data-mall-link="rakuten"]').attr('href')).toContain('pid=6');
    expect($('.mall-item img.ad-pixel').map((_, img) => $(img).attr('src')).get()).toEqual([
      'https://ad.jp.ap.valuecommerce.com/servlet/gifbanner?sid=1&pid=5',
      'https://ad.jp.ap.valuecommerce.com/servlet/gifbanner?sid=1&pid=6',
    ]);
    // 直販ボタンは直接リンクのままでも、PR は直販ボタンの右に1つだけ
    expect($('[data-affiliate-link]').attr('href')).toBe(productUrl);
    expect($('.pr-label').length).toBe(1);
    // Yahoo!は商品ページへの直接リンクのまま
    expect($('[data-mall-link="yahoo"]').attr('href')).toBe('https://store.shopping.yahoo.co.jp/sanwadirect/cr-last1.html');
  });

  it('商品APIのアフィリエイトリンクがあればそちらを優先する', async () => {
    const at = new Date().toISOString();
    const offer: Offer = { stand_id: stand.id, shop: 'sanwa_direct', url: productUrl, price_jpy: 5000, availability: 'in_stock', image_url: null, mpn: null, checked_at: at, last_success_at: at, missing_count: 0, error_count: 0, last_error: null, affiliate_url: 'https://ck.jp.ap.valuecommerce.com/servlet/referral?sid=1&pid=9&vc_url=x', pv_img_url: 'https://ad.jp.ap.valuecommerce.com/servlet/gifbanner?sid=1&pid=9' };
    const container = await AstroContainer.create();
    const $ = load(await container.renderToString(ProductCard, { props: { television, stand, compatibility: null, offer, offers: [offer], directIds: ids } }));
    expect($('[data-affiliate-link]').attr('href')).toBe(offer.affiliate_url);
    // 説明欄は運営者の一行コメント（data/stand-specs.csv）だけ。
    expect($('.product-description').text()).toBe(standSpec(stand.id)?.oneLiner ?? '');
  });

  it('品番の下には一行コメントを出し、販売店の商品説明は転載しない', async () => {
    const at = new Date().toISOString();
    const offer: Offer = { stand_id: stand.id, shop: 'sanwa_direct', url: productUrl, price_jpy: 32800, availability: 'in_stock', image_url: null, mpn: null, checked_at: at, last_success_at: at, missing_count: 0, error_count: 0, last_error: null, affiliate_url: null, pv_img_url: null, description: 'キャスター付きスタンド。高さ110〜170cm可変。' };
    const container = await AstroContainer.create();
    const $ = load(await container.renderToString(ProductCard, { props: { television, stand, compatibility: null, offer, offers: [offer] } }));
    expect($('h3').next('.product-description').text()).toBe(standSpec(stand.id)!.oneLiner);
    expect($.html()).not.toContain('キャスター付きスタンド。高さ110〜170cm可変。');
  });
});
