import { getPublishedCatalog } from './cms-catalog';
import { isIndexEvidence, type Catalog, type Compatibility, type Television } from './data';

/**
 * スタンド・壁掛け金具ごとの対応テレビ（商品ページ・まとめページ用）。
 * 適合情報は約3万件あり、EmDash の一覧APIで読むと1件ずつの展開に時間がかかるため、
 * D1（ec_compatibility）を直接読む。D1 が使えない・表の形が変わった場合は EmDash の一覧APIへ戻す。
 * 一覧に出すのは型番ページと同じく「確認済み」と「仕様上適合」だけ（非対応・判断材料不足は出さない）。
 */

export type FitStatus = 'confirmed' | 'candidate';
export const fitStatuses: readonly FitStatus[] = ['confirmed', 'candidate'];
/** 商品1件に対応するテレビ1台。 */
export interface StandFit { television_id: string; status: FitStatus; checked_at: string | null; hasEvidence: boolean }
/** 商品ごとの対応テレビの件数。hasEvidence は型番ページと同じインデックス条件（出典URLと確認日あり）の行があるか。 */
export interface StandCounts { confirmed: number; candidate: number; latestCheckedAt: string | null; hasEvidence: boolean }
export type StandSummary = Map<string, StandCounts>;

export interface StandDatabase {
  prepare(query: string): {
    bind(...values: unknown[]): { all<T = Record<string, unknown>>(): Promise<{ results: T[] }> };
    all<T = Record<string, unknown>>(): Promise<{ results: T[] }>;
  };
}

const ID = /^[a-z0-9][a-z0-9-]{0,99}$/u;
const DATE = /^\d{4}-\d{2}-\d{2}$/u;
const PUBLISHED = `status = 'published' AND deleted_at IS NULL AND compatibility_status IN ('confirmed', 'candidate')`;
const EVIDENCE = `CASE WHEN NULLIF(evidence_url, '') IS NOT NULL AND NULLIF(checked_at, '') IS NOT NULL THEN 1 ELSE 0 END`;

export const STAND_FITS_SQL = `SELECT television_id, compatibility_status, NULLIF(checked_at, '') AS checked_at, ${EVIDENCE} AS has_evidence
FROM ec_compatibility WHERE ${PUBLISHED} AND stand_id = ?`;

/** テレビIDを絞るとき（画面サイズ別のまとめ）は、検証済みのIDだけを SQL の文字列として並べる（D1 は bind の数に上限がある）。 */
export function standSummarySql(televisionIds?: readonly string[]): string {
  let where = PUBLISHED;
  if (televisionIds) {
    const ids = televisionIds.filter(id => ID.test(id));
    where += ids.length ? ` AND television_id IN (${ids.map(id => `'${id}'`).join(', ')})` : ' AND 0';
  }
  return `SELECT stand_id, compatibility_status, COUNT(*) AS n, MAX(NULLIF(checked_at, '')) AS latest_checked_at, MAX(${EVIDENCE}) AS has_evidence
FROM ec_compatibility WHERE ${where} GROUP BY stand_id, compatibility_status`;
}

const isFit = (status: unknown): status is FitStatus => status === 'confirmed' || status === 'candidate';
const dateOrNull = (value: unknown): string | null => typeof value === 'string' && DATE.test(value) ? value : null;
const emptyCounts = (): StandCounts => ({ confirmed: 0, candidate: 0, latestCheckedAt: null, hasEvidence: false });

function addCounts(summary: StandSummary, standId: string, status: FitStatus, count: number, checkedAt: string | null, hasEvidence: boolean): void {
  const current = summary.get(standId) ?? emptyCounts();
  current[status] += count;
  if (checkedAt && (!current.latestCheckedAt || checkedAt > current.latestCheckedAt)) current.latestCheckedAt = checkedAt;
  if (hasEvidence) current.hasEvidence = true;
  summary.set(standId, current);
}

interface SummaryRow { stand_id: unknown; compatibility_status: unknown; n: unknown; latest_checked_at: unknown; has_evidence: unknown }
export async function readStandSummary(db: StandDatabase, televisionIds?: readonly string[]): Promise<StandSummary> {
  const { results } = await db.prepare(standSummarySql(televisionIds)).all<SummaryRow>();
  const summary: StandSummary = new Map();
  for (const row of results) {
    if (typeof row.stand_id !== 'string' || !ID.test(row.stand_id) || !isFit(row.compatibility_status)) continue;
    const count = Number(row.n);
    if (!Number.isInteger(count) || count <= 0) continue;
    addCounts(summary, row.stand_id, row.compatibility_status, count, dateOrNull(row.latest_checked_at), Number(row.has_evidence) === 1);
  }
  return summary;
}

/** 商品 × テレビの区分（画面サイズなど）ごとの対応テレビの件数（ブランド別の対応表）。 */
export type BandCounts = Map<string, Map<string, { confirmed: number; candidate: number }>>;
type BandOf = (television: Television) => string | null;
const BAND = /^[a-z0-9]{1,10}$/u;

/** 表は1回だけ走査する（区分ごとに問い合わせると、D1 の読み取り行数が区分の数だけ増えるため）。 */
export function standBandSql(standIds: readonly string[], televisions: readonly Television[], bandOf: BandOf): string | null {
  const bands = new Map<string, string[]>();
  for (const tv of televisions) {
    const band = bandOf(tv);
    if (band && BAND.test(band) && ID.test(tv.id)) bands.set(band, [...(bands.get(band) ?? []), tv.id]);
  }
  const stands = standIds.filter(id => ID.test(id));
  if (!bands.size || !stands.length) return null;
  const quote = (ids: readonly string[]) => ids.map(id => `'${id}'`).join(',');
  const cases = [...bands].map(([band, ids]) => `WHEN television_id IN (${quote(ids)}) THEN '${band}'`).join(' ');
  return `SELECT stand_id, compatibility_status, CASE ${cases} END AS band, COUNT(*) AS n
FROM ec_compatibility WHERE ${PUBLISHED} AND stand_id IN (${quote(stands)}) GROUP BY 1, 2, 3`;
}

function addBand(counts: BandCounts, standId: string, band: string, status: FitStatus, count: number): void {
  const row = counts.get(standId) ?? new Map<string, { confirmed: number; candidate: number }>();
  const cell = row.get(band) ?? { confirmed: 0, candidate: 0 };
  cell[status] += count;
  row.set(band, cell);
  counts.set(standId, row);
}

interface BandRow { stand_id: unknown; compatibility_status: unknown; band: unknown; n: unknown }
export async function readStandBandCounts(db: StandDatabase, standIds: readonly string[], televisions: readonly Television[], bandOf: BandOf): Promise<BandCounts> {
  const counts: BandCounts = new Map();
  const sql = standBandSql(standIds, televisions, bandOf);
  if (!sql) return counts;
  const { results } = await db.prepare(sql).all<BandRow>();
  for (const row of results) {
    const count = Number(row.n);
    if (typeof row.stand_id !== 'string' || !ID.test(row.stand_id) || typeof row.band !== 'string' || !isFit(row.compatibility_status) || !Number.isInteger(count) || count <= 0) continue;
    addBand(counts, row.stand_id, row.band, row.compatibility_status, count);
  }
  return counts;
}

export function standBandCountsFromCatalog(compatibility: readonly Compatibility[], standIds: readonly string[], televisions: readonly Television[], bandOf: BandOf): BandCounts {
  const only = new Set(standIds);
  const bands = new Map(televisions.map(tv => [tv.id, bandOf(tv)]));
  const counts: BandCounts = new Map();
  for (const entry of compatibility) {
    const band = bands.get(entry.television_id);
    if (band && only.has(entry.stand_id) && isFit(entry.status)) addBand(counts, entry.stand_id, band, entry.status, 1);
  }
  return counts;
}

interface FitRow { television_id: unknown; compatibility_status: unknown; checked_at: unknown; has_evidence: unknown }
export async function readStandFits(db: StandDatabase, standId: string): Promise<StandFit[]> {
  const { results } = await db.prepare(STAND_FITS_SQL).bind(standId).all<FitRow>();
  return results.flatMap((row): StandFit[] => typeof row.television_id === 'string' && ID.test(row.television_id) && isFit(row.compatibility_status)
    ? [{ television_id: row.television_id, status: row.compatibility_status, checked_at: dateOrNull(row.checked_at), hasEvidence: Number(row.has_evidence) === 1 }]
    : []);
}

/** 読み込み済みの適合情報から同じ集計を作る（テスト・D1 が使えないとき用）。 */
export function standSummaryFromCatalog(catalog: Pick<Catalog, 'compatibility'>, televisionIds?: readonly string[]): StandSummary {
  const only = televisionIds ? new Set(televisionIds) : null;
  const summary: StandSummary = new Map();
  for (const entry of catalog.compatibility) {
    if (!isFit(entry.status) || (only && !only.has(entry.television_id))) continue;
    addCounts(summary, entry.stand_id, entry.status, 1, entry.checked_at, isIndexEvidence(entry));
  }
  return summary;
}

export function standFitsFromCatalog(compatibility: readonly Compatibility[], standId: string): StandFit[] {
  return compatibility.flatMap((entry): StandFit[] => entry.stand_id === standId && isFit(entry.status)
    ? [{ television_id: entry.television_id, status: entry.status, checked_at: entry.checked_at, hasEvidence: isIndexEvidence(entry) }]
    : []);
}

/* ---------- 公開ページ用（D1 → だめなら EmDash の一覧API） ---------- */

async function database(): Promise<StandDatabase | null> {
  try {
    // @ts-expect-error cloudflare:workers is resolved by the Cloudflare adapter.
    const { env } = await import('cloudflare:workers');
    return (env.DB as StandDatabase | undefined) ?? null;
  } catch {
    return null;
  }
}

const CACHE_TTL_MS = 5 * 60 * 1000;
const MAX_CACHE_ENTRIES = 50;
const summaryCache = new Map<string, { at: number; summary: StandSummary }>();
const bandCache = new Map<string, { at: number; counts: BandCounts }>();
export function clearStandSummaryCache(): void { summaryCache.clear(); bandCache.clear(); }

/** 商品ごとの対応テレビの件数。televisionIds を渡すと、そのテレビだけで数える（画面サイズ別のまとめ）。 */
export async function getStandSummary(televisionIds?: readonly string[]): Promise<StandSummary> {
  const key = televisionIds ? [...televisionIds].sort().join(',') : '*';
  const hit = summaryCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.summary;
  let summary: StandSummary | null = null;
  const db = await database();
  if (db) {
    try { summary = await readStandSummary(db, televisionIds); }
    catch (error) { console.error('[stands] summary query failed:', error); }
  }
  summary ??= standSummaryFromCatalog(await getPublishedCatalog(), televisionIds);
  if (summaryCache.size >= MAX_CACHE_ENTRIES) summaryCache.clear();
  summaryCache.set(key, { at: Date.now(), summary });
  return summary;
}

/** 商品 × 区分ごとの対応テレビの件数（ブランド別の対応表）。 */
export async function getStandBandCounts(standIds: readonly string[], televisions: readonly Television[], bandOf: BandOf): Promise<BandCounts> {
  const key = [...standIds].sort().join(',');
  const hit = bandCache.get(key);
  if (hit && Date.now() - hit.at < CACHE_TTL_MS) return hit.counts;
  let counts: BandCounts | null = null;
  const db = await database();
  if (db) {
    try { counts = await readStandBandCounts(db, standIds, televisions, bandOf); }
    catch (error) { console.error('[stands] band query failed:', error); }
  }
  counts ??= standBandCountsFromCatalog((await getPublishedCatalog()).compatibility, standIds, televisions, bandOf);
  if (bandCache.size >= MAX_CACHE_ENTRIES) bandCache.clear();
  bandCache.set(key, { at: Date.now(), counts });
  return counts;
}

/** 1商品に対応するテレビ。 */
export async function getStandFits(standId: string): Promise<StandFit[]> {
  const db = await database();
  if (db) {
    try { return await readStandFits(db, standId); }
    catch (error) { console.error('[stands] fits query failed:', error); }
  }
  const catalog = await getPublishedCatalog({ compatibility: { standId } });
  return standFitsFromCatalog(catalog.compatibility, standId);
}
