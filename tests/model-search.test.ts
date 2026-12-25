import { describe, expect, it } from 'vitest';
import { loadCatalog } from '../src/lib/csv';
import { buildSearchIndex, createModelSearch } from '../src/lib/model-search';

const index = buildSearchIndex(loadCatalog().televisions);
const search = createModelSearch(index);
const first = (query: string) => search(query).results[0];

describe('全ページ共通の型番検索', () => {
  it('ハイフン・大文字小文字・全角の違いを問わず型番を見つける', () => {
    for (const query of ['K-98XR50', 'k98xr50', 'Ｋ－９８ＸＲ５０']) {
      expect(first(query)).toMatchObject({ match: 'exact', item: { url: '/sony/k-98xr50/' } });
    }
  });

  it('メーカーの呼び名と型番の一部を組み合わせて探せる', () => {
    for (const query of ['ソニー 98', 'SONY 98型', 'ブラビア 98インチ']) {
      const { maker, results } = search(query);
      expect(maker?.name).toBe('SONY');
      expect(results.length).toBeGreaterThan(0);
      expect(results.every(({ item }) => item.manufacturer === 'SONY')).toBe(true);
    }
    expect(search('TVS REGZA 50').results.every(({ item }) => item.manufacturer === 'TVS REGZA')).toBe(true);
  });

  it('メーカー名だけなら、そのメーカーの一覧へ案内する', () => {
    for (const query of ['レグザ', 'tvs regza', '東芝']) expect(search(query)).toMatchObject({ maker: { url: '/tvs-regza/' }, results: [] });
  });

  it('登録の無い型番を、一致した型番として出さない', () => {
    expect(search('ZZZZ999999')).toEqual({ maker: null, results: [] });
    expect(search('  ')).toEqual({ maker: null, results: [] });
  });
});
