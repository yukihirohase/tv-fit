import { createSearch, type SearchItem, type SearchResult } from './search';
import { getManufacturers } from './manufacturers';
import { televisionPath, type Television } from './data';

/** どのページからでも使う型番検索（ヘッダーの「型番で検索」）の索引。/search-index.json で配る。 */
export interface SearchIndex {
  makers: { name: string; url: string; count: number }[];
  items: SearchItem[];
}
export function buildSearchIndex(televisions: readonly Television[]): SearchIndex {
  return {
    makers: getManufacturers(televisions).map(({ name, url, televisions: list }) => ({ name, url, count: list.length })),
    items: televisions.map(tv => ({ id: tv.id, manufacturer: tv.manufacturer, model: tv.model, url: televisionPath(tv), screen_inches: tv.screen_inches })),
  };
}

/** メーカーの呼び名・ブランド名（「ソニー 65」「レグザ 50E350M」のような入力に使う）。 */
const makerAliases: Record<string, readonly string[]> = {
  SONY: ['ソニー', 'bravia', 'ブラビア'],
  Panasonic: ['パナソニック', 'パナ', 'viera', 'ビエラ'],
  SHARP: ['シャープ', 'aquos', 'アクオス'],
  'TVS REGZA': ['regza', 'レグザ', '東芝', 'toshiba'],
  LG: ['エルジー'],
  Hisense: ['ハイセンス'],
};
const fold = (value: string) => value.normalize('NFKC').toLowerCase().trim();

export interface ModelSearchResult {
  /** 入力に含まれていたメーカー。 */
  maker: SearchIndex['makers'][number] | null;
  results: SearchResult[];
}

export function createModelSearch(index: SearchIndex) {
  const search = createSearch(index.items);
  const names = index.makers.map(maker => ({ maker, names: [maker.name, ...(makerAliases[maker.name] ?? [])].map(fold) }));
  return (query: string): ModelSearchResult => {
    // 「TVS REGZA」のように空白を含むメーカー名は、先に1語にまとめる。
    let text = fold(query);
    let maker: ModelSearchResult['maker'] = null;
    for (const entry of names) for (const name of entry.names) {
      if (!maker && name.includes(' ') && text.includes(name)) { maker = entry.maker; text = text.replace(name, ' '); }
    }
    const rest = text.split(/\s+/u).filter(token => {
      if (!token) return false;
      const found = maker ? undefined : names.find(entry => entry.names.some(name => name === token || (token.length >= 3 && name.startsWith(token))));
      if (found) { maker = found.maker; return false; }
      return true;
    // 「65型」「65インチ」は型番に含まれる数字（65）として探す。
    }).map(token => token.replace(/^(\d{2,3})(?:v?型|インチ|inch)$/u, '$1'));
    return { maker, results: rest.length ? search(rest.join(''), maker?.name) : [] };
  };
}
