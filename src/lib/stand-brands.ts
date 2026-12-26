/**
 * スタンド・壁掛け金具のブランド別「対応表」（/stands/maker/{slug}/）と、大型テレビの壁掛けの比較。
 * 件数・範囲はすべて登録済みのテレビと適合情報から数える。推測の値は作らない。
 */
import type { Stand, Television } from './data';
import type { FaqItem } from './faq';
import { sizeBandLabel, sizeBands, standName, televisionsInBand, type SizeBand, type StandListItem } from './stand-pages';
import type { BandCounts } from './stand-compatibility';

export interface StandBrand { slug: string; manufacturer: string; label: string; short: string; lead: string }
export const standBrands: readonly StandBrand[] = [
  { slug: 'equals', manufacturer: 'EQUALS', label: 'EQUALS（イコールズ）WALL', short: 'EQUALS WALL', lead: '壁寄せテレビスタンド・キャスター付きスタンド「WALL（ウォール）」シリーズ' },
  { slug: 'hayami', manufacturer: 'ハヤミ工産', label: 'ハヤミ工産', short: 'ハヤミ工産', lead: '壁寄せテレビスタンド・キャスター付きスタンド・壁掛け金具' },
  { slug: 'sanwa', manufacturer: 'サンワサプライ', label: 'サンワサプライ', short: 'サンワサプライ', lead: 'キャスター付きスタンド・壁寄せテレビスタンド・卓上スタンド・壁掛け金具' },
];
export const brandPath = (brand: Pick<StandBrand, 'slug'>): string => `/stands/maker/${brand.slug}/`;
export const brandOf = (stand: Pick<Stand, 'manufacturer'>): StandBrand | null => standBrands.find(brand => brand.manufacturer === stand.manufacturer) ?? null;

export const brandTitle = (brand: StandBrand, count: number): string => `${brand.label} テレビ対応表（${count}製品）｜TV FIT`;
export const brandDescription = (brand: StandBrand, count: number): string =>
  `${brand.label}の${count}製品について、対応するテレビの機種数を画面サイズ別の表で掲載。耐荷重・対応VESAを比べ、製品ごとにテレビの型番まで確認できます。`;

/** 対応表の列：登録済みのテレビがある画面サイズの区分。 */
export const tableBands = (televisions: readonly Television[]): { band: SizeBand; label: string }[] =>
  sizeBands.filter(band => televisionsInBand(band, televisions).length > 0).map(band => ({ band, label: sizeBandLabel(band, televisions) }));

export const bandTotal = (counts: BandCounts, standId: string, band: SizeBand): number => {
  const cell = counts.get(standId)?.get(band.slug);
  return (cell?.confirmed ?? 0) + (cell?.candidate ?? 0);
};

/** ブランド別ページのよくある質問。答えは画面の対応表と同じ値から作り、該当する製品が無い質問は出さない。 */
export function brandFaq(brand: StandBrand, items: readonly StandListItem[], counts: BandCounts, televisions: readonly Television[]): FaqItem[] {
  const faq: FaqItem[] = [{
    question: `${brand.short}が自分のテレビに対応しているか、どう確認しますか？`,
    answer: '対応表で製品名を選ぶと、対応するテレビの型番一覧を確認できます。テレビの型番は、背面のラベルや取扱説明書で末尾の記号まで確かめてください。画面サイズが同じでも、VESA（取付穴の間隔）と本体重量が違えば取り付けられないことがあります。',
  }];
  const large = sizeBands.find(band => band.slug === '75')!;
  const fits = items.filter(item => bandTotal(counts, item.stand.id, large) > 0)
    .sort((a, b) => bandTotal(counts, b.stand.id, large) - bandTotal(counts, a.stand.id, large));
  if (fits.length > 0) {
    const label = sizeBandLabel(large, televisions);
    const names = fits.slice(0, 3).map(item => `${item.stand.sku}（${bandTotal(counts, item.stand.id, large)}機種）`).join('、');
    faq.push({
      question: `${label}のテレビに対応する${brand.short}の製品はありますか？`,
      answer: `${label}のテレビに1機種以上対応する製品は${fits.length}件あります。対応する機種が多いのは${names}です。機種数は「確認済み」と「仕様上適合」の合計です。`,
    });
  }
  const strongest = [...items].sort((a, b) => b.stand.max_weight_kg - a.stand.max_weight_kg)[0];
  if (strongest) {
    const max = strongest.stand.max_weight_kg;
    const names = items.filter(item => item.stand.max_weight_kg === max).map(item => item.stand.sku);
    faq.push({
      question: `${brand.short}で耐荷重がいちばん大きい製品は？`,
      answer: `掲載中の製品では、耐荷重${max}kgの${names.slice(0, 3).join('、')}${names.length > 3 ? `など${names.length}製品` : ''}です。テレビ本体（付属スタンドを除く）の重量が耐荷重以下であることに加え、VESAと対応画面サイズも確認してください。`,
    });
  }
  return faq;
}

/* ---------- 大型テレビの壁掛け（画面サイズ別ページの 75・85・100型） ---------- */

export const isLargeBand = (band: SizeBand): boolean => band.min >= 71;

export interface BandFacts { weights: { min: number; median: number; max: number; count: number } | null; vesa: { pattern: string; count: number }[] }
/** 区分に登録済みのテレビの、本体重量の範囲と多い VESA。値の無いテレビは数えない。 */
export function bandFacts(televisions: readonly Television[]): BandFacts {
  const weights = televisions.flatMap(tv => tv.weight_kg ?? []).sort((a, b) => a - b);
  const patterns = new Map<string, number>();
  for (const tv of televisions) {
    if (tv.vesa_width_mm === null || tv.vesa_height_mm === null) continue;
    const pattern = `${tv.vesa_width_mm}×${tv.vesa_height_mm}`;
    patterns.set(pattern, (patterns.get(pattern) ?? 0) + 1);
  }
  return {
    weights: weights.length ? { min: weights[0]!, median: weights[Math.floor((weights.length - 1) / 2)]!, max: weights.at(-1)!, count: weights.length } : null,
    vesa: [...patterns].map(([pattern, count]) => ({ pattern, count })).sort((a, b) => b.count - a.count || a.pattern.localeCompare(b.pattern, 'ja', { numeric: true })),
  };
}

export const largeWallTitle = (label: string): string => `${label}テレビの壁掛け金具・スタンド比較｜耐荷重・VESA・対応機種｜TV FIT`;

export function largeWallFaq(label: string, facts: BandFacts, wall: readonly StandListItem[]): FaqItem[] {
  const faq: FaqItem[] = [];
  if (facts.weights) faq.push({
    question: `${label}のテレビの重さはどのくらいですか？`,
    answer: `掲載中の${label}のテレビ${facts.weights.count}機種では、本体重量（付属スタンドを除く）は${facts.weights.min}〜${facts.weights.max}kg、中央値は${facts.weights.median}kgです。壁掛け金具は、お使いの型番の重量が耐荷重以下のものを選んでください。`,
  });
  if (facts.vesa.length) faq.push({
    question: `${label}のテレビのVESA（取付穴の間隔）は？`,
    answer: `掲載中の${label}のテレビでは、${facts.vesa.slice(0, 3).map(item => `${item.pattern}mm（${item.count}機種）`).join('、')}が多く見られます。同じサイズでも型番によって違うため、型番のページで確認してください。`,
  });
  const top = wall[0];
  if (top) faq.push({
    question: `${label}のテレビに対応する機種が多い壁掛け金具は？`,
    answer: `${standName(top.stand)}（耐荷重${top.stand.max_weight_kg}kg）で、${label}のテレビ${top.counts.confirmed + top.counts.candidate}機種に対応します（確認済み${top.counts.confirmed}機種・仕様上適合${top.counts.candidate}機種）。取り付けには壁の下地・強度の確認も必要です。`,
  });
  return faq;
}
