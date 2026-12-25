/**
 * 型番ページの「取付メモ」：その型番の寸法・取付穴の位置・背面の形と、一覧の商品との組み合わせで分かること。
 * data/tv-details.csv・data/stand-specs.csv の値だけから作り、値の無い項目は出さない（推測で補わない）。
 */
import type { Stand, Television } from './data';
import type { StandSpec } from './stand-specs';
import type { TvDetail } from './tv-details';

export interface MemoItem { label: string; text: string }
export interface StandHeight { stand: Stand; minMm: number; maxMm: number }
export interface MountMemo {
  items: MemoItem[];
  /** 取付部（ブラケット）中心の高さが公表されている床置きスタンドに付けたときの、テレビの下端の高さ。 */
  standHeights: StandHeight[];
  visual: boolean;
  /** 寸法図から読んだ値（VESAの位置・背面の形・ネジ）を含む。 */
  fromDrawing: boolean;
  sourceUrl: string | null;
  checkedAt: string | null;
}

const mm = (value: number) => `${Math.round(value).toLocaleString('ja-JP')}mm`;
const cm = (value: number) => `約${(Math.round(value) / 10).toLocaleString('ja-JP', { maximumFractionDigits: 1 })}cm`;

export function mountMemo(
  tv: Television,
  detail: TvDetail | null,
  stands: readonly Stand[],
  specOf: (standId: string) => StandSpec | null,
  /** 「〇〇48件で」の〇〇。一覧が対応商品の一部だけのページでは「対応する」にする。 */
  scope = '一覧の',
): MountMemo {
  const items: MemoItem[] = [];
  const standHeights: StandHeight[] = [];
  if (detail) {
    if (detail.widthMm !== null && detail.heightMm !== null) {
      items.push({ label: '本体の大きさ（スタンドなし）', text: `幅 ${mm(detail.widthMm)} × 高さ ${mm(detail.heightMm)}${detail.depthMm !== null ? ` × 奥行 ${mm(detail.depthMm)}` : ''}` });
    } else if (detail.widthMm !== null) {
      items.push({ label: '本体の幅', text: mm(detail.widthMm) });
    }
    if (detail.heightWithStandMm !== null) {
      const extra = [detail.depthWithStandMm !== null ? `奥行 ${mm(detail.depthWithStandMm)}` : null, detail.standWidthMm !== null ? `スタンドの幅 ${mm(detail.standWidthMm)}` : null].filter(Boolean);
      items.push({ label: '付属スタンドで置いたとき', text: `高さ ${mm(detail.heightWithStandMm)}${extra.length ? `、${extra.join('、')}` : ''}` });
    }
    if (detail.tabletopMinWidthMm !== null && detail.tabletopMinDepthMm !== null) {
      items.push({ label: '付属スタンドに必要な台の大きさ', text: `天板 幅 ${mm(detail.tabletopMinWidthMm)} × 奥行 ${mm(detail.tabletopMinDepthMm)} 以上（メーカー公表値）` });
    }
    const center = detail.vesaCenterFromBottomMm;
    if (center !== null && tv.vesa_width_mm !== null && tv.vesa_height_mm !== null) {
      const fromTop = detail.heightMm !== null ? `、上端から ${cm(detail.heightMm - center)}` : '';
      items.push({ label: '取付穴（VESA）の位置', text: `${tv.vesa_width_mm}×${tv.vesa_height_mm}mm の穴の中心は、本体の下端から ${cm(center)}${fromTop}。本体の中心より${detail.heightMm !== null && center < detail.heightMm / 2 ? '下' : '上'}にあります。` });
      for (const stand of stands) {
        const spec = specOf(stand.id);
        if (stand.stand_type === 'wall' || spec?.bracketCenterMinMm == null || spec.bracketCenterMaxMm == null) continue;
        standHeights.push({ stand, minMm: spec.bracketCenterMinMm - center, maxMm: spec.bracketCenterMaxMm - center });
      }
    }
    if (detail.backShape === 'flat') {
      items.push({ label: '背面の形', text: '背面はほぼ一定の厚さです。' });
    } else if (detail.backShape === 'lower_bulge') {
      items.push({ label: '背面の形', text: '背面は上部が薄く、下半分が厚いタイプです。金具・スタンドの支柱が厚い部分や端子・ケーブルに当たらないか、取付前に確認してください。' });
    }
    if (detail.screw) {
      items.push({ label: '取付ネジの径', text: `${detail.screw}（長さとスペーサーの要否は、テレビと金具の取扱説明書で確認してください）` });
    }
  }
  // 一覧の商品（スタンド・壁掛け金具）の耐荷重の余裕
  if (tv.weight_kg !== null && stands.length > 0) {
    const margins = stands.map(stand => Math.round((stand.max_weight_kg - tv.weight_kg!) * 10) / 10);
    const min = Math.min(...margins), max = Math.max(...margins);
    const ample = margins.filter(margin => margin >= tv.weight_kg! * 0.2).length;
    items.push({ label: '耐荷重の余裕', text: `${scope}${stands.length}件で ${min}〜${max}kg（本体 ${tv.weight_kg}kg）。本体重量の20%以上の余裕があるのは${ample}件です。` });
  }
  const fromDrawing = !!detail && (detail.vesaCenterFromBottomMm !== null || detail.backShape !== null || detail.screw !== null);
  return { items, standHeights, fromDrawing, visual: detail?.visual ?? false, sourceUrl: detail?.sourceUrl ?? null, checkedAt: detail?.checkedAt ?? null };
}
