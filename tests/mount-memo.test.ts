import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { loadCatalog } from '../src/lib/csv';
import { mountMemo } from '../src/lib/mount-memo';
import { standSpec, type StandSpec } from '../src/lib/stand-specs';
import { parseTvDetails, tvDetail, type TvDetail } from '../src/lib/tv-details';

const data = loadCatalog(resolve('data'));
const tv = data.televisions.find(item => item.id === 'sony-k-65xr80m2')!;
const blank: TvDetail = { widthMm: null, heightMm: null, depthMm: null, heightWithStandMm: null, depthWithStandMm: null, standWidthMm: null, tabletopMinWidthMm: null, tabletopMinDepthMm: null, vesaCenterFromBottomMm: null, backShape: null, screw: null, visual: false, sourceUrl: null, checkedAt: null };

describe('mount memo', () => {
  it('describes the registered dimensions, hole position and screw of a real model', () => {
    const memo = mountMemo(tv, tvDetail(tv.id), [], standSpec);
    const text = Object.fromEntries(memo.items.map(item => [item.label, item.text]));
    expect(text['本体の大きさ（スタンドなし）']).toBe('幅 1,443mm × 高さ 830mm × 奥行 34mm');
    expect(text['取付穴（VESA）の位置']).toBe('300×300mm の穴の中心は、本体の下端から 約24cm、上端から 約59cm。本体の中心より下にあります。');
    expect(text['取付ネジの径']).toContain('M6');
    expect(memo.sourceUrl).toMatch(/^https:\/\/www\.sony\.jp\//);
  });

  it('computes the bottom-edge height only for floor stands that publish their bracket centre', () => {
    const stands = data.stands.filter(stand => ['sanwa-100-pl012', 'sanwa-cr-plkg10'].includes(stand.id));
    const memo = mountMemo(tv, { ...blank, heightMm: 830, vesaCenterFromBottomMm: 240 }, stands, standSpec);
    expect(memo.standHeights.map(row => [row.stand.sku, row.minMm, row.maxMm])).toEqual([['100-PL012', 1175 - 240, 1575 - 240]]);
    expect(memo.items.find(item => item.label === '耐荷重の余裕')?.text).toMatch(/^一覧の2件で /);
  });

  it('says nothing about values that are not recorded', () => {
    const memo = mountMemo({ ...tv, weight_kg: null }, blank, [], () => null as StandSpec | null);
    expect(memo).toEqual({ items: [], standHeights: [], fromDrawing: false, visual: false, sourceUrl: null, checkedAt: null });
    const back = mountMemo(tv, { ...blank, backShape: 'lower_bulge' }, [], () => null);
    expect(back.items).toEqual([expect.objectContaining({ label: '背面の形', text: expect.stringContaining('下半分が厚い') })]);
  });

  it('flags values read visually from drawings', () => {
    const lg = data.televisions.find(item => item.id === 'lg-oled65g5pjb')!;
    expect(mountMemo(lg, tvDetail(lg.id), [], standSpec).visual).toBe(true);
    expect(() => parseTvDetails('a,b\n')).toThrow('見出し');
  });
});
