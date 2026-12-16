import { describe, expect, it } from 'vitest';
import { resolve } from 'node:path';
import { loadCatalog } from '../src/lib/csv';
import { manufacturerFaq, manufacturerSummary, modelFaq, modelSummary, standFaq, standSummaryText } from '../src/lib/page-answers';
import { llmsFullTxt, llmsTxt } from '../src/lib/sitemap';
import { organizationNode, pageGraph } from '../src/lib/structured-data';

const fixtures = loadCatalog(resolve('fixtures/catalog'), { allowFixtures: true });
const tv = { ...fixtures.televisions[0]!, screen_inches: 55, weight_kg: 17.4, vesa_width_mm: 300, vesa_height_mm: 300 };
const floor = fixtures.stands.find(stand => stand.stand_type !== 'wall')!;
const wall = fixtures.stands.find(stand => stand.stand_type === 'wall')!;

describe('model page answers', () => {
  it('states the specs and separates confirmed from candidate counts', () => {
    const text = modelSummary(tv, { stands: [{ stand: floor, status: 'confirmed' }, { stand: floor, status: 'candidate' }], wall: [{ stand: wall, status: 'candidate' }] });
    expect(text).toContain('55型・本体重量17.4kg・VESA 300 × 300mm');
    expect(text).toContain('テレビスタンド2件・壁掛け金具1件');
    expect(text).toContain('個別確認済み1件・仕様上適合2件');
  });

  it('asks only questions it can answer from the data', () => {
    const unknown = { ...tv, weight_kg: null, vesa_width_mm: null, vesa_height_mm: null };
    expect(modelFaq(unknown, { stands: [], wall: [] })).toEqual([]);
    const questions = modelFaq(tv, { stands: [{ stand: floor, status: 'confirmed' }], wall: [{ stand: wall, status: 'candidate' }] }).map(item => item.question);
    expect(questions.some(q => q.includes('VESA'))).toBe(true);
    expect(questions.some(q => q.includes('重さ'))).toBe(true);
    expect(questions.some(q => q.includes('壁掛けできますか'))).toBe(true);
    expect(questions.some(q => q.includes('一番安い'))).toBe(false);
  });

  it('quotes the shown cheapest price with its shop and date', () => {
    const cheapest = { entry: { stand: floor, compatibility: null, offer: null, offers: [] }, priceJpy: 12800, shopName: 'Amazon', priceAt: '2026-12-14', onSale: false };
    const faq = modelFaq(tv, { stands: [{ stand: floor, status: 'candidate' }], wall: [], cheapest: { stand: cheapest, wall: null } });
    expect(faq.find(item => item.question.includes('一番安い'))?.answer).toContain('12,800円・税込、Amazon、2026-12-14時点');
  });
});

describe('stand and manufacturer answers', () => {
  it('summarises a stand with its fit counts', () => {
    const input = { confirmed: 3, candidate: 5, sizeRange: '43〜65型', manufacturers: ['SONY', 'SHARP'], makerSizeRange: '32〜65型' };
    expect(standSummaryText(floor, input)).toContain('対応するテレビ8機種（43〜65型、SONY・SHARP）');
    expect(standFaq(floor, input)[0]!.answer).toContain('メーカーが示す対応画面サイズは32〜65型');
    expect(standFaq(floor, { ...input, confirmed: 0, candidate: 0 }).map(item => item.question)).toHaveLength(2);
  });

  it('summarises a manufacturer with sizes and common VESA patterns', () => {
    const text = manufacturerSummary('SONY', [tv, { ...tv, id: 'b', screen_inches: 65 }, { ...tv, id: 'c', screen_inches: 43, vesa_width_mm: 200, vesa_height_mm: 200 }]);
    expect(text).toContain('3機種');
    expect(text).toContain('画面サイズは43〜65型');
    expect(text).toContain('300×300mm（2機種）');
    expect(manufacturerSummary('SONY', [])).toBeNull();
  });

  it('explains model numbers only when every listed model contains its screen size', () => {
    const models = [{ ...tv, id: 'a', model: 'KJ-55X81L', screen_inches: 55 }, { ...tv, id: 'b', model: 'KJ-65X81L', screen_inches: 65 }, { ...tv, id: 'c', model: 'KJ-43X81L', screen_inches: 43 }];
    const faq = manufacturerFaq('SONY', models);
    expect(faq[0]!.question).toBe('SONYのテレビの型番はどこで確認できますか？');
    expect(faq.find(item => item.question.includes('数字'))?.answer).toContain('3機種では、型番に含まれる数字が画面サイズ（型）と一致しています（例：KJ-43X81Lは43型）');
    expect(manufacturerFaq('SONY', [...models, { ...tv, id: 'd', model: 'XRJ-A80L', screen_inches: 77 }]).some(item => item.question.includes('数字'))).toBe(false);
    expect(manufacturerFaq('SONY', [])).toHaveLength(1);
  });
});

describe('organization and llms-full.txt', () => {
  it('adds the publisher to every page graph', () => {
    const graph = pageGraph({ url: 'https://tv-fit.com/about/', name: 'a', description: 'b', siteUrl: 'https://tv-fit.com' }) as { '@graph': Record<string, unknown>[] };
    expect(graph['@graph']).toContainEqual(organizationNode('https://tv-fit.com'));
    expect(graph['@graph'].find(node => node['@type'] === 'WebPage')?.publisher).toEqual({ '@id': 'https://tv-fit.com/#organization' });
  });

  it('lists indexable models with their specs and links it from llms.txt', () => {
    const real = { ...tv, id: 'tv-test-1', manufacturer: 'SONY', model: 'TEST-55', source_url: 'https://www.sony.jp/bravia/' };
    const summary = new Map([['tv-test-1', { latestCheckedAt: '2026-04-02', hasEvidence: true }]]);
    const full = llmsFullTxt([real], summary, 'https://tv-fit.com', true);
    expect(full).toContain('- [SONY TEST-55](https://tv-fit.com/sony/test-55/): 55型、本体重量17.4kg、VESA 300×300mm、適合情報の最終確認 2026-04-02');
    expect(llmsFullTxt([real], summary, 'https://tv-fit.com', false)).not.toContain('TEST-55');
    expect(llmsTxt([real], summary, 'https://tv-fit.com', true)).toContain('https://tv-fit.com/llms-full.txt');
  });
});
