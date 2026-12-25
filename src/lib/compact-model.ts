/**
 * 型番ページの「絞り込み表示」（2026-12-25 から Panasonic・SHARP で試行）。
 *
 * 型番ページどうしは対応商品の一覧がほぼ同じで、Google に「クロール済み・未登録」とされるページが増えた。
 * 対象メーカーでは、機種固有の情報（取付メモ）を上に出し、商品は各一覧 COMPACT_LIMIT 件までにする。
 * 残りの商品は ?all=1 の全件表示（インデックスしない）で見られる。
 * 効果は、対象外のメーカーと登録率を比べて判断する（開始時：Panasonic 24/58・SHARP 29/60）。
 */
import { manufacturerSlug } from './data';

export const compactManufacturers: ReadonlySet<string> = new Set(['panasonic', 'sharp']);
export const COMPACT_LIMIT = 6;
export const ALL_PARAM = 'all';

export const isCompactManufacturer = (manufacturer: string): boolean => compactManufacturers.has(manufacturerSlug(manufacturer));

interface ListedEntry { stand: { id: string }; compatibility: { status: string } | null }

/**
 * 一覧から出す商品を選ぶ。結論ブロックで選んだ商品（pinned。カードへのリンク先になるため必ず残す）→ 確認済み → 残り の順に
 * limit 件まで選び、元の並び（在庫・売れ筋順）のまま返す。
 */
export function compactEntries<T extends ListedEntry>(entries: readonly T[], pinned: ReadonlySet<string>, limit = COMPACT_LIMIT): T[] {
  const priority = (entry: T) => pinned.has(entry.stand.id) ? 0 : entry.compatibility?.status === 'confirmed' ? 1 : 2;
  const required = entries.filter(entry => priority(entry) === 0).length;
  const chosen = new Set([...entries].sort((a, b) => priority(a) - priority(b)).slice(0, Math.max(limit, required)));
  return entries.filter(entry => chosen.has(entry));
}
