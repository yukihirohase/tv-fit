import { describe, expect, it } from 'vitest';
import { experimental_AstroContainer as AstroContainer } from 'astro/container';
import { load } from 'cheerio';
import { loadCatalog } from '../src/lib/csv';
import { televisionPath } from '../src/lib/data';
import { requiredBracketNote } from '../src/lib/compatibility-notes';

const note = 'このディスプレイはVESA取付に別売（FLT-Fは付属）のVESA取付用金具が必要です。';

describe('VESA取付に別売の金具が要る機種の注意', () => {
  it('メモから金具の注意だけを取り出す', () => {
    expect(requiredBracketNote(`仕様上の候補（メーカーによる個別の適合確認ではありません）。取付前に確認してください。${note}`)).toBe(note);
    expect(requiredBracketNote('仕様上の候補（メーカーによる個別の適合確認ではありません）。')).toBeNull();
    expect(requiredBracketNote('テレビの横幅700mm×高さ440mm未満ではブラケットがテレビからはみ出る可能性があります。')).toBeNull();
  });

  // 登録済みの実データ（data/）で型番ページを描画する。
  const catalog = loadCatalog('data');
  const render = async (id: string) => {
    const television = catalog.televisions.find(item => item.id === id)!;
    const { default: TelevisionPage } = await import('../src/pages/[manufacturer]/[model].astro');
    const container = await AstroContainer.create();
    const html = await container.renderToString(TelevisionPage, {
      props: { television, catalog, ranking: null, tvOffer: null },
      request: new Request(`https://example.invalid${televisionPath(television)}`),
    });
    return { html, $: load(html) };
  };

  it('EIZO FLT は、おすすめより上と、すべての商品カードに注意を出す', async () => {
    const { html, $ } = await render('eizo-flt');
    expect($('.detail-bracket-note').text()).toContain(note);
    expect(html.indexOf('detail-bracket-note')).toBeLessThan(html.indexOf('class="conclusion"'));
    expect($('.product-card').length).toBeGreaterThan(0);
    $('.product-card').each((_, card) => { expect($(card).text()).toContain(note); });
  });

  it('金具の要らない機種には出さない', async () => {
    const { html, $ } = await render('eizo-ev2740x');
    expect($('.detail-bracket-note').length).toBe(0);
    expect(html).not.toContain('VESA取付用金具が必要');
  });
});
