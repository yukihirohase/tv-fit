import type { CmsCatalogRows, CmsCollection, CmsEntryRow } from './cms-mapping';
import type { CompatibilityScope } from './cms-catalog';

/**
 * 公開ページ用に、EmDash の公開済みコンテンツ（D1 の ec_*）を直接読む。
 * D1 は日本から離れた地域にあり、1回の問い合わせの往復に 0.2〜0.3 秒かかる。EmDash の一覧APIは
 * 100件ずつ順番に読むため、テレビ600機種で7往復になり、型番ページの初回表示が3〜6秒かかっていた。
 * 必要な列だけを1表1回の SQL で、同時に読む。
 */
export interface CatalogDatabase {
  prepare(query: string): {
    bind(...values: unknown[]): { all<T = Record<string, unknown>>(): Promise<{ results: T[] }> };
  };
}
/** 適合情報の全件（3万件以上）は1回の応答には大きすぎるので、直接読みの対象にしない。 */
export type DirectScope = Exclude<CompatibilityScope, 'all'>;

const columns: Record<CmsCollection, string> = {
  televisions: 'id, external_id, manufacturer, model, screen_inches, weight_kg, vesa_width_mm, vesa_height_mm, source_url, release_date',
  stands: 'id, external_id, manufacturer, sku, stand_type, max_weight_kg, vesa_patterns, source_url, product_url',
  compatibility: 'id, television_id, stand_id, compatibility_status, evidence_type, evidence_url, checked_at, notes',
};
/** EmDash の一覧API（公開済み・id 昇順）と同じ条件・並び。 */
export function publishedRowsSql(collection: CmsCollection, where?: 'television_id' | 'stand_id'): string {
  return `SELECT ${columns[collection]} FROM ec_${collection}
WHERE deleted_at IS NULL AND status = 'published'${where ? ` AND ${where} = ?` : ''} ORDER BY id`;
}

async function rows(db: CatalogDatabase, collection: CmsCollection, where?: 'television_id' | 'stand_id', value?: string): Promise<CmsEntryRow[]> {
  const { results } = await db.prepare(publishedRowsSql(collection, where)).bind(...(where ? [value] : [])).all();
  return results.map(row => ({ id: String(row.id), data: row }));
}

export type ProductRows = Pick<CmsCatalogRows, 'televisions' | 'stands'>;
export async function readProductRows(db: CatalogDatabase): Promise<ProductRows> {
  const [televisions, stands] = await Promise.all([rows(db, 'televisions'), rows(db, 'stands')]);
  return { televisions, stands };
}
export async function readCompatibilityRows(db: CatalogDatabase, scope: DirectScope): Promise<CmsEntryRow[]> {
  if (scope === 'none') return [];
  return 'televisionId' in scope
    ? rows(db, 'compatibility', 'television_id', scope.televisionId)
    : rows(db, 'compatibility', 'stand_id', scope.standId);
}
