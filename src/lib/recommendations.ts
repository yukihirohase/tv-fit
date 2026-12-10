/**
 * 型番ページ冒頭の「結論ブロック」：設置タイプごとのおすすめと、最安。
 *
 * 選び方（運営者と合意したルール）：一覧に表示している商品（確認済み・仕様上適合、販売終了を除く）のうち、
 *   1. 確認済みを優先
 *   2. 在庫あり（または在庫不明）を優先（取り寄せ → 在庫なし の順に後ろ）
 *   3. 耐荷重の余裕がテレビ本体重量の20%以上を優先
 *   4. 売れ筋順位が上
 *   5. 安い順（表示中の価格）
 * 広告報酬は考慮しない。最安は「スタンド（床置き・卓上）」と「壁掛け金具」に分けて、表示中（48時間以内に確認）の価格だけで決める。
 */
import type { Compatibility, Stand, Television } from './data';
import { displayOffer, primaryOffer, RAKUTEN_SHOP, shops, YAHOO_SHOP, type Offer } from './offers';
import type { StandSpec } from './stand-specs';

export const MARGIN_RATIO = 0.2;

export type PickCategory = 'wall_close' | 'floor_caster' | 'tabletop' | 'wall';
export const pickCategories: readonly { key: PickCategory; label: string }[] = [
  { key: 'wall_close', label: '壁寄せ' },
  { key: 'floor_caster', label: 'キャスター付き' },
  { key: 'tabletop', label: '卓上' },
  { key: 'wall', label: '壁掛け' },
];

export interface CandidateEntry {
  stand: Stand;
  compatibility: Compatibility | null;
  offer: Offer | null;
  offers: readonly Offer[];
}

export interface Pick {
  category: PickCategory;
  label: string;
  entry: CandidateEntry;
  status: 'confirmed' | 'candidate';
  /** 耐荷重 − テレビ本体重量（kg）。本体重量が不明なら null。 */
  marginKg: number | null;
  oneLiner: string | null;
}

export interface Cheapest {
  entry: CandidateEntry;
  priceJpy: number;
  shopName: string;
  priceAt: string | null;
}

export interface Recommendations {
  picks: Pick[];
  /** 最安のスタンド（床置き・卓上）と最安の壁掛け金具。 */
  cheapest: { stand: Cheapest | null; wall: Cheapest | null };
}

export function categoryOf(stand: Stand, spec: StandSpec | null): PickCategory | null {
  if (stand.stand_type === 'wall') return 'wall';
  if (stand.stand_type === 'tabletop' || spec?.style === 'tabletop') return 'tabletop';
  if (spec?.style === 'wall_close') return 'wall_close';
  if (spec?.style === 'floor_caster') return 'floor_caster';
  return null;
}

const availabilityRank = { in_stock: 0, unknown: 0, backorder: 1, out_of_stock: 2, discontinued: 3 } as const;

/** カードに表示している価格（代表の販売店と楽天市場・Yahoo!ショッピング）。古い・不明な価格は含めない。 */
export function shownPrices(entry: CandidateEntry, now: Date): { priceJpy: number; shopName: string; priceAt: string | null }[] {
  const records = [entry.offer ?? primaryOffer(entry.offers, now), ...[RAKUTEN_SHOP, YAHOO_SHOP].map(shop => entry.offers.find(item => item.shop === shop && item.last_success_at))];
  const seen = new Set<string>();
  const prices: { priceJpy: number; shopName: string; priceAt: string | null }[] = [];
  for (const record of records) {
    if (!record || seen.has(record.shop)) continue;
    seen.add(record.shop);
    const view = displayOffer(record, now);
    if (view?.price_jpy != null) prices.push({ priceJpy: view.price_jpy, shopName: shops[record.shop]?.name ?? record.shop, priceAt: view.priceAt });
  }
  return prices;
}

export function recommend(
  tv: Television,
  entries: readonly CandidateEntry[],
  specOf: (standId: string) => StandSpec | null,
  rankOf: (sku: string) => number | null,
  now: Date,
): Recommendations {
  const listed = entries.filter(entry => {
    const status = entry.compatibility?.status;
    const availability = displayOffer(entry.offer ?? primaryOffer(entry.offers, now), now)?.availability;
    return (status === 'confirmed' || status === 'candidate') && availability !== 'discontinued';
  });
  const marginOf = (entry: CandidateEntry) => tv.weight_kg === null ? null : Math.round((entry.stand.max_weight_kg - tv.weight_kg) * 10) / 10;
  const lowestPrice = (entry: CandidateEntry) => Math.min(...shownPrices(entry, now).map(price => price.priceJpy), Number.POSITIVE_INFINITY);
  const key = (entry: CandidateEntry) => {
    const availability = displayOffer(entry.offer ?? primaryOffer(entry.offers, now), now)?.availability ?? 'unknown';
    const margin = marginOf(entry);
    return [
      entry.compatibility?.status === 'confirmed' ? 0 : 1,
      availabilityRank[availability],
      margin === null || tv.weight_kg === null || margin >= tv.weight_kg * MARGIN_RATIO ? 0 : 1,
      rankOf(entry.stand.sku) ?? Number.POSITIVE_INFINITY,
      lowestPrice(entry),
    ];
  };
  const compare = (a: CandidateEntry, b: CandidateEntry) => {
    const ka = key(a), kb = key(b);
    for (let i = 0; i < ka.length; i += 1) if (ka[i] !== kb[i]) return ka[i]! - kb[i]!;
    return 0;
  };
  const picks: Pick[] = [];
  for (const { key: category, label } of pickCategories) {
    const best = listed.filter(entry => categoryOf(entry.stand, specOf(entry.stand.id)) === category).sort(compare)[0];
    if (!best) continue;
    picks.push({
      category, label, entry: best,
      status: best.compatibility!.status as 'confirmed' | 'candidate',
      marginKg: marginOf(best),
      oneLiner: specOf(best.stand.id)?.oneLiner ?? null,
    });
  }
  const cheapestOf = (wall: boolean) => {
    let cheapest: Cheapest | null = null;
    for (const entry of listed.filter(item => (item.stand.stand_type === 'wall') === wall)) {
      for (const price of shownPrices(entry, now)) {
        if (!cheapest || price.priceJpy < cheapest.priceJpy) cheapest = { entry, ...price };
      }
    }
    return cheapest;
  };
  return { picks, cheapest: { stand: cheapestOf(false), wall: cheapestOf(true) } };
}

/** カルーセルの1ブロック。同じ商品が複数の観点（おすすめ・最安）で選ばれたら1つにまとめ、ラベルを並べる。 */
export interface ConclusionItem {
  entry: CandidateEntry;
  /** 例：「壁寄せならこれ」「最安のスタンド」。選ばれた順。 */
  labels: { key: PickCategory | 'cheapest-stand' | 'cheapest-wall'; text: string }[];
  status: 'confirmed' | 'candidate';
  marginKg: number | null;
  oneLiner: string | null;
  /** 最安として選ばれたときの価格（カードの代表価格と販売店が違うことがあるので別に持つ）。 */
  cheapest: Omit<Cheapest, 'entry'> | null;
}

export function conclusionItems(tv: Television, recommendations: Recommendations, oneLinerOf: (standId: string) => string | null): ConclusionItem[] {
  const items: ConclusionItem[] = [];
  const itemFor = (entry: CandidateEntry) => {
    let item = items.find(existing => existing.entry.stand.id === entry.stand.id);
    if (!item) {
      item = {
        entry, labels: [],
        status: entry.compatibility?.status === 'confirmed' ? 'confirmed' : 'candidate',
        marginKg: tv.weight_kg === null ? null : Math.round((entry.stand.max_weight_kg - tv.weight_kg) * 10) / 10,
        oneLiner: oneLinerOf(entry.stand.id),
        cheapest: null,
      };
      items.push(item);
    }
    return item;
  };
  for (const pick of recommendations.picks) itemFor(pick.entry).labels.push({ key: pick.category, text: `${pick.label}ならこれ` });
  for (const [key, text, found] of [['cheapest-stand', '最安のスタンド', recommendations.cheapest.stand], ['cheapest-wall', '最安の壁掛け金具', recommendations.cheapest.wall]] as const) {
    if (!found) continue;
    const item = itemFor(found.entry);
    item.labels.push({ key, text });
    item.cheapest = { priceJpy: found.priceJpy, shopName: found.shopName, priceAt: found.priceAt };
  }
  return items;
}
