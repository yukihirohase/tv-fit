/**
 * 型番ページ・商品ページの「要点」と「よくある質問」。
 *
 * 検索結果やAIの回答に引用されやすいよう、ページの主な問い（VESAは？重さは？対応スタンドは？）に
 * 1〜2文で言い切って答える。本文と構造化データ（FAQPage）は同じ文面を使う。
 *
 * 方針
 * - 画面に表示している値・件数・商品だけを使う。分からない値の質問は出さない（推測で補わない）。
 * - 「確認済み」と「仕様上適合」を必ず区別して書く。
 */
import type { Stand, Television } from './data';
import type { FaqItem } from './faq';
import type { Cheapest } from './recommendations';
import { standName, standTypeLabels } from './stand-pages';

export interface ListedStand { stand: Stand; status: string | undefined }

export interface ModelAnswerInput {
  /** 画面の「対応するテレビスタンド」一覧（表示順）。 */
  stands: readonly ListedStand[];
  /** 画面の「対応する壁掛け金具」一覧（表示順）。 */
  wall: readonly ListedStand[];
  /** 結論ブロックの最安（表示中の価格だけで選んだもの）。 */
  cheapest?: { stand: Cheapest | null; wall: Cheapest | null };
}

const yen = (value: number) => `${value.toLocaleString('ja-JP')}円`;
const vesaOf = (tv: Television) => tv.vesa_width_mm !== null && tv.vesa_height_mm !== null ? `${tv.vesa_width_mm} × ${tv.vesa_height_mm}mm` : null;
const confirmedCount = (list: readonly ListedStand[]) => list.filter(item => item.status === 'confirmed').length;
const breakdown = (list: readonly ListedStand[]) => {
  const confirmed = confirmedCount(list);
  return `メーカー等の個別確認済み${confirmed}件・仕様上適合${list.length - confirmed}件`;
};
/** 一覧の上位（表示順）を例として挙げる。 */
const examples = (list: readonly ListedStand[], max = 3) => list.slice(0, max).map(item => standName(item.stand)).join('、');

function cheapestText(item: Cheapest): string {
  return `${standName(item.entry.stand)}（${yen(item.priceJpy)}・税込、${item.shopName}${item.priceAt ? `、${item.priceAt}時点` : ''}）`;
}

/** 型番ページ冒頭の要点（1〜2文）。 */
export function modelSummary(tv: Television, input: ModelAnswerInput): string {
  const name = `${tv.manufacturer} ${tv.model}`;
  const specs = [
    tv.screen_inches !== null ? `${tv.screen_inches}型` : null,
    tv.weight_kg !== null ? `本体重量${tv.weight_kg}kg` : null,
    vesaOf(tv) ? `VESA ${vesaOf(tv)}` : null,
  ].filter((part): part is string => part !== null);
  const first = specs.length ? `${name}は${specs.join('・')}のテレビです。` : `${name}のテレビスタンド・壁掛け金具の適合情報です。`;
  const all = [...input.stands, ...input.wall];
  if (all.length === 0) return `${first}対応するテレビスタンド・壁掛け金具は確認中です。`;
  return `${first}対応するテレビスタンド${input.stands.length}件・壁掛け金具${input.wall.length}件を掲載しています（${breakdown(all)}）。`;
}

/** 全機種で同じ文面の質問。絞り込み表示（src/lib/compact-model.ts）では出さない。 */
export const STATUS_QUESTION = '「確認済み」と「仕様上適合」の違いは？';

/** 型番ページのよくある質問。値が分からない質問は出さない。 */
export function modelFaq(tv: Television, input: ModelAnswerInput): FaqItem[] {
  const name = `${tv.manufacturer} ${tv.model}`;
  const vesa = vesaOf(tv);
  const items: FaqItem[] = [];
  if (vesa) {
    items.push({
      question: `${name}のVESA（壁掛け・スタンド用の取付穴の間隔）は？`,
      answer: `横 × 縦 ${vesa}です。スタンドや壁掛け金具は、このVESAに対応し、耐荷重が本体重量を上回るものを選んでください。`,
    });
  }
  if (tv.weight_kg !== null) {
    items.push({
      question: `${name}の重さは？`,
      answer: `付属スタンドを除くテレビ本体の重量は${tv.weight_kg}kgです。スタンドや壁掛け金具の耐荷重と比べるのはこの値です。`,
    });
  }
  if (input.stands.length > 0) {
    items.push({
      question: `${name}に対応するテレビスタンドは？`,
      answer: `TV FITでは${input.stands.length}件を掲載しています（${breakdown(input.stands)}）。在庫・売れ筋順の上位は${examples(input.stands)}です。`,
    });
  }
  if (vesa && input.wall.length > 0) {
    items.push({
      question: `${name}は壁掛けできますか？`,
      answer: `VESA ${vesa}の取付穴があり、対応する壁掛け金具を${input.wall.length}件掲載しています（${breakdown(input.wall)}）。在庫・売れ筋順の上位は${examples(input.wall)}です。壁の下地・強度と施工条件は専門業者に確認してください。`,
    });
  }
  const cheapest = [
    input.cheapest?.stand ? `テレビスタンドは${cheapestText(input.cheapest.stand)}` : null,
    input.cheapest?.wall ? `壁掛け金具は${cheapestText(input.cheapest.wall)}` : null,
  ].filter((part): part is string => part !== null);
  if (cheapest.length) {
    items.push({
      question: `${name}に対応するスタンド・壁掛け金具で一番安いのは？`,
      answer: `表示時点の最安は、${cheapest.join('、')}です。価格・在庫は変わるため、購入先で最新の情報を確認してください。`,
    });
  }
  if (input.stands.length + input.wall.length > 0) {
    items.push({
      question: STATUS_QUESTION,
      answer: '「確認済み」はメーカー等がこの型番との適合を個別に確認した商品、「仕様上適合」はVESAと耐荷重、推奨のテレビサイズの仕様が合う商品です。仕様上適合は個別の取付適合を確認していないため、背面の形状やネジ、配線との干渉を確認してください。',
    });
  }
  return items;
}

/* ---------- 商品ページ（/stands/{id}/） ---------- */

export interface StandAnswerInput {
  confirmed: number;
  candidate: number;
  /** 対応テレビの画面サイズの範囲（例：43〜65型）。 */
  sizeRange: string | null;
  /** 対応テレビのメーカー（表示順）。 */
  manufacturers: readonly string[];
  /** メーカーが示す対応画面サイズ（仕様欄と同じ表記）。 */
  makerSizeRange: string | null;
}

const makerList = (manufacturers: readonly string[]) => manufacturers.slice(0, 5).join('・') + (manufacturers.length > 5 ? 'など' : '');

export function standSummaryText(stand: Stand, input: StandAnswerInput): string {
  const name = standName(stand);
  const vesa = stand.vesa_patterns.map(p => `${p.width}×${p.height}`).join('・');
  const first = `${name}は耐荷重${stand.max_weight_kg}kg・VESA ${vesa}mm対応の${standTypeLabels[stand.stand_type]}です。`;
  const total = input.confirmed + input.candidate;
  if (total === 0) return `${first}対応するテレビは確認中です。`;
  return `${first}TV FITでは対応するテレビ${total}機種（${input.sizeRange ? `${input.sizeRange}、` : ''}${makerList(input.manufacturers)}）を掲載しています（メーカー等の個別確認済み${input.confirmed}機種・仕様上適合${input.candidate}機種）。`;
}

export function standFaq(stand: Stand, input: StandAnswerInput): FaqItem[] {
  const name = standName(stand);
  const vesa = stand.vesa_patterns.map(p => `${p.width}×${p.height}`).join('・');
  const total = input.confirmed + input.candidate;
  const items: FaqItem[] = [
    {
      question: `${name}の耐荷重と対応VESAは？`,
      answer: `耐荷重は${stand.max_weight_kg}kg、対応VESA（横×縦）は${vesa}mmです。${input.makerSizeRange ? `メーカーが示す対応画面サイズは${input.makerSizeRange}です。` : ''}`,
    },
  ];
  if (total > 0) {
    items.push({
      question: `${name}に対応するテレビは？`,
      answer: `TV FITでは${total}機種を掲載しています（${input.sizeRange ? `${input.sizeRange}、` : ''}${makerList(input.manufacturers)}）。うちメーカー等の個別確認済みが${input.confirmed}機種、仕様上適合が${input.candidate}機種です。型番ごとの根拠は各テレビのページで確認できます。`,
    });
  }
  items.push({
    question: `${name}が自分のテレビに合うか確かめるには？`,
    answer: 'テレビの正式型番（末尾の記号まで）で一覧を探すか、テレビ本体の重量が耐荷重以下で、VESA（背面の取付穴の間隔）が対応表にあるかを確認してください。あわせて、ネジ・スペーサーの指定と、背面の段差や配線との干渉を取扱説明書で確認してください。',
  });
  return items;
}

/* ---------- メーカーページ ---------- */

/** メーカーページの要点：掲載機種数・画面サイズの範囲・多いVESA。 */
export function manufacturerSummary(name: string, televisions: readonly Television[]): string | null {
  if (televisions.length === 0) return null;
  const inches = televisions.flatMap(tv => tv.screen_inches ?? []);
  const sizes = inches.length ? `画面サイズは${Math.min(...inches)}〜${Math.max(...inches)}型` : null;
  const counts = new Map<string, number>();
  for (const tv of televisions) {
    const vesa = vesaOf(tv);
    if (vesa) counts.set(vesa, (counts.get(vesa) ?? 0) + 1);
  }
  const common = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 3)
    .map(([vesa, n]) => `${vesa.replace(' × ', '×')}（${n}機種）`);
  const vesa = common.length ? `多いVESAは${common.join('・')}` : null;
  const facts = [sizes, vesa].filter((part): part is string => part !== null);
  return `TV FITでは${name}のテレビ${televisions.length}機種を掲載しています${facts.length ? `。${facts.join('、')}です` : ''}。型番を選ぶと、対応するテレビスタンド・壁掛け金具と適合の根拠を確認できます。`;
}

/** 型番の数字の部分に画面サイズ（インチ）が含まれるか。 */
const modelHasInches = (tv: Television) => tv.screen_inches !== null
  && new RegExp(`(?<!\\d)${Math.round(tv.screen_inches)}(?!\\d)`).test(tv.model);

/**
 * メーカーページのよくある質問（「〇〇 テレビ 型番 一覧」「型番 調べ方」で探す人向け）。
 * 型番の確認場所はサイト共通の説明（vesaFaq）と同じ内容。型番と画面サイズの関係は、
 * 掲載している全機種で確かめられたときだけ書く（推測で一般化しない）。
 */
export function manufacturerFaq(name: string, televisions: readonly Television[]): FaqItem[] {
  const items: FaqItem[] = [{
    question: `${name}のテレビの型番はどこで確認できますか？`,
    answer: 'テレビ背面のラベルに記載されています。リモコンで開ける設定画面や取扱説明書でも確認できます。同じシリーズでも末尾の記号で別の機種になるため、末尾の記号まで一致しているか確認してください。',
  }];
  const sized = televisions.filter(tv => tv.screen_inches !== null);
  if (sized.length >= 3 && sized.every(modelHasInches)) {
    const sample = [...sized].sort((a, b) => a.model.localeCompare(b.model, 'ja', { numeric: true }))[0]!;
    items.push({
      question: `${name}のテレビの型番の数字は何を表していますか？`,
      answer: `TV FITに掲載している${name}のテレビ${sized.length}機種では、型番に含まれる数字が画面サイズ（型）と一致しています（例：${sample.model}は${sample.screen_inches}型）。数字以外の部分が違うと別の機種になるため、スタンドの適合は型番全体で確認してください。`,
    });
  }
  if (televisions.length > 0) {
    items.push({
      question: `${name}のテレビに合うテレビスタンド・壁掛け金具の探し方は？`,
      answer: 'この一覧から正式な型番を選ぶと、その型番のVESA（背面の取付穴の間隔）・本体重量と、対応するテレビスタンド・壁掛け金具を確認できます。メーカー等が個別に確認した「確認済み」と、VESAと耐荷重などの仕様が合う「仕様上適合」を区別して表示しています。',
    });
  }
  return items;
}
