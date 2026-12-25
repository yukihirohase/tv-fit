import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadCatalog } from '../src/lib/csv';
import { clearPublishedCatalogCache, getPublishedCatalog } from '../src/lib/cms-catalog';
import type { CatalogDatabase } from '../src/lib/cms-direct';
import { catalogCollections, toCmsRecord, type CmsCollection } from '../src/lib/cms-mapping';
import { guessTelevisionId, type Compatibility, type Stand, type Television } from '../src/lib/data';

const validation = { allowFixtures: true, now: new Date('2026-11-09T00:00:00Z') };
const fixture = () => loadCatalog('fixtures/catalog', validation);

/** 本番と同じ列名の表を SQLite に作り、実際の SQL を流す。 */
function database() {
  const sqlite = new DatabaseSync(':memory:');
  const catalog = fixture();
  let next = 0;
  const insert = (collection: CmsCollection, row: Television | Stand | Compatibility, status = 'published', deletedAt: string | null = null) => {
    const record = { id: `${collection}-${String(next++).padStart(4, '0')}`, status, deleted_at: deletedAt, ...toCmsRecord(collection, row) } as Record<string, SQLInputValue>;
    const names = Object.keys(record);
    sqlite.prepare(`INSERT INTO ec_${collection} (${names.join(', ')}) VALUES (${names.map(() => '?').join(', ')})`).run(...Object.values(record));
  };
  for (const collection of catalogCollections) {
    sqlite.exec(`CREATE TABLE ec_${collection} (id TEXT PRIMARY KEY, status TEXT, deleted_at TEXT, ${Object.keys(toCmsRecord(collection, catalog[collection][0]!)).join(', ')})`);
    for (const row of catalog[collection]) insert(collection, row);
  }
  const queries: string[] = [];
  const db: CatalogDatabase = {
    prepare: query => ({
      bind: (...values) => ({
        async all<T>() {
          queries.push(query);
          return { results: sqlite.prepare(query).all(...values as SQLInputValue[]) as T[] };
        },
      }),
    }),
  };
  return { catalog, db, insert, queries, sqlite };
}

beforeEach(() => clearPublishedCatalogCache());
afterEach(() => { clearPublishedCatalogCache(); vi.restoreAllMocks(); });

describe('direct D1 catalog loading', () => {
  it('reads each table once and returns the same catalog as the CMS list API', async () => {
    const { catalog, db, queries } = database();
    const televisionId = catalog.compatibility[0]!.television_id;
    expect(await getPublishedCatalog({ db, validation, compatibility: { televisionId } })).toEqual({
      ...catalog, compatibility: catalog.compatibility.filter(entry => entry.television_id === televisionId),
    });
    expect(queries).toHaveLength(3);
  });

  it('never returns draft or deleted rows', async () => {
    const { catalog, db, insert } = database();
    const tv = catalog.televisions[0]!;
    insert('televisions', { ...tv, id: 'fixture-draft', model: 'DRAFT-1' }, 'draft');
    insert('televisions', { ...tv, id: 'fixture-deleted', model: 'DELETED-1' }, 'published', '2026-11-01');
    expect((await getPublishedCatalog({ db, validation, compatibility: 'none' })).televisions).toEqual(catalog.televisions);
  });

  it('reuses the product lists, and reloads them when a new product appears in the compatibility rows', async () => {
    const { catalog, db, insert, queries } = database();
    await getPublishedCatalog({ db, validation, compatibility: 'none' });
    queries.length = 0;
    const entry = catalog.compatibility[0]!;
    await getPublishedCatalog({ db, validation, compatibility: { televisionId: entry.television_id } });
    expect(queries).toHaveLength(1);
    const added = { ...catalog.stands.find(stand => stand.id === entry.stand_id)!, id: 'fixture-stand-added', sku: 'ADDED-1' };
    insert('stands', added);
    insert('compatibility', { ...entry, stand_id: added.id });
    const updated = await getPublishedCatalog({ db, validation, compatibility: { televisionId: entry.television_id } });
    expect(updated.stands.map(stand => stand.id)).toContain(added.id);
    expect(updated.compatibility.map(item => item.stand_id)).toContain(added.id);
  });

  it('returns no compatibility rows for an unknown television', async () => {
    const { catalog, db } = database();
    expect(await getPublishedCatalog({ db, validation, compatibility: { televisionId: "x' OR 1=1 --" } })).toEqual({ ...catalog, compatibility: [] });
  });

  it('logs a failed direct query instead of returning a partial catalog', async () => {
    const { db, sqlite } = database();
    sqlite.exec('DROP TABLE ec_stands');
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    await getPublishedCatalog({ db, validation, compatibility: 'none' }).catch(() => null);
    expect(error).toHaveBeenCalledWith('[catalog] direct query failed:', expect.stringContaining('ec_stands'));
  });
});

describe('television id guessed from the URL', () => {
  it('matches the registered ids, including REGZA whose id omits TVS', () => {
    expect(guessTelevisionId('sharp', '4t-c65hq1')).toBe('sharp-4t-c65hq1');
    expect(guessTelevisionId('tvs-regza', '65x990s')).toBe('regza-65x990s');
  });
});
