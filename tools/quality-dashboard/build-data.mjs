// データ品質ダッシュボード（Claude 上のアーティファクト）が読むデータを作る。
//
//   git fetch origin cms-snapshot
//   node tools/quality-dashboard/build-data.mjs tools/quality-dashboard/out
//
// - CMS の内容：cms-snapshot ブランチ（GitHub Actions「CMS snapshot」が毎日書き出す）。
//   ブランチが無ければ main の data/*.csv で代用する（公開状態は空欄になる）。
// - main の data/*.csv と CMS の食い違いを csv-diff.json にまとめる。
// - 直近1か月に main で追加したテレビ・変わった適合情報を changes.json にまとめる（「自動化」タブ用、changes.mjs）。
// - 出力ディレクトリの中身をアーティファクトの files として公開する。
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parse } from 'csv-parse/sync';
import { buildChanges } from './changes.mjs';

const out = resolve(process.argv[2] ?? 'tools/quality-dashboard/out');
const root = resolve(import.meta.dirname, '../..');
const collections = ['televisions', 'stands', 'compatibility'];
const extras = ['tv-details', 'stand-specs'];
const numeric = new Set(['screen_inches', 'weight_kg', 'vesa_width_mm', 'vesa_height_mm', 'max_weight_kg']);

function fromSnapshot(name) {
  try {
    return execFileSync('git', ['show', `origin/cms-snapshot:${name}`], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  } catch { return null; }
}
// main の data/*.csv は origin/main から読む（作業ツリーが別ブランチでも main と比べられる）。無ければ作業ツリー。
const MAIN = process.env.MAIN_REF || 'origin/main';
const local = name => {
  try { return execFileSync('git', ['show', `${MAIN}:data/${name}`], { cwd: root, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] }); }
  catch { return readFileSync(resolve(root, 'data', name), 'utf8'); }
};
const rows = text => parse(text, { columns: true, bom: true, skip_empty_lines: true });

mkdirSync(out, { recursive: true });
const snapshotMeta = fromSnapshot('meta.json');
const meta = snapshotMeta
  ? { ...JSON.parse(snapshotMeta), source_kind: 'cms', snapshot_commit: execFileSync('git', ['log', '-1', '--format=%s', 'origin/cms-snapshot'], { cwd: root, encoding: 'utf8' }).trim() }
  : { exported_at: null, source_kind: 'csv', source: 'main の data/*.csv（CMS スナップショットが未作成のため代用）' };
meta.main_commit = execFileSync('git', ['log', '-1', '--format=%h %ad %s', '--date=iso', MAIN], { cwd: root, encoding: 'utf8' }).trim();
meta.built_at = new Date().toISOString();

const diff = [];
for (const collection of collections) {
  const csvText = local(`${collection}.csv`);
  const cmsText = snapshotMeta ? fromSnapshot(`${collection}.csv`) : null;
  writeFileSync(resolve(out, `${collection}.csv`), cmsText ?? csvText);
  if (!cmsText) continue;
  const key = row => collection === 'compatibility' ? `${row.television_id}|${row.stand_id}` : row.id;
  const cms = new Map(rows(cmsText).map(row => [key(row), row]));
  const csv = new Map(rows(csvText).map(row => [key(row), row]));
  for (const [id, row] of csv) {
    const other = cms.get(id);
    if (!other) { diff.push({ collection, id, kind: 'missing_in_cms' }); continue; }
    const fields = [];
    for (const [field, value] of Object.entries(row)) {
      const a = (value ?? '').trim(); const b = (other[field] ?? '').trim();
      const same = numeric.has(field) && a !== '' && b !== '' ? Number(a) === Number(b) : a === b;
      if (!same) fields.push({ field, csv: a, cms: b });
    }
    if (fields.length) diff.push({ collection, id, kind: 'changed', fields });
  }
  for (const id of cms.keys()) if (!csv.has(id)) diff.push({ collection, id, kind: 'missing_in_csv' });
}
for (const name of extras) writeFileSync(resolve(out, `${name}.csv`), local(`${name}.csv`));
writeFileSync(resolve(out, 'csv-diff.json'), JSON.stringify(diff));
writeFileSync(resolve(out, 'meta.json'), JSON.stringify(meta, null, 2));
const changes = buildChanges({ root, ref: MAIN });
writeFileSync(resolve(out, 'changes.json'), JSON.stringify(changes));
console.log(`出力: ${out}（${meta.source_kind === 'cms' ? 'CMS スナップショット' : 'main の CSV で代用'}、CSVとCMSの食い違い ${diff.length}件、直近1か月の追加テレビ ${changes.tv.length}件・適合情報の変更 ${changes.cp.length}件）`);
