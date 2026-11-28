// CMS（https://tv-fit.com の EmDash）に登録されている全件を、公開状態つきの CSV に書き出す（読み取りのみ）。
//
//   EMDASH_BASE_URL=https://tv-fit.com EMDASH_API_TOKEN=... npm run cms:snapshot -- --out snapshot
//
// - 下書き・公開済みの両方を書き出し、各行の末尾に cms_status（draft / published など）を付ける。
// - CSV の列は data/*.csv と同じ（id は external_id、適合の status は compatibility_status から）。
// - 値の検証はしない。CMS に入っている値をそのまま出す（品質チェックの材料にするため）。
// - GitHub Actions「CMS snapshot」がこれを実行し、cms-snapshot ブランチに置く。データ品質ダッシュボードが読む。
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { csvColumns } from '../src/lib/data';
import { catalogCollections, toCatalogRecord } from '../src/lib/cms-mapping';
import { listExistingCmsRows } from './cms-import';

function cell(value: unknown): string {
  const text = value === null || value === undefined ? ''
    : Array.isArray(value) ? value.map(item => (item && typeof item === 'object' && 'width' in item && 'height' in item)
      ? `${(item as { width: unknown }).width}x${(item as { height: unknown }).height}` : String(item)).join(';')
    : String(value);
  return /[",\r\n]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
}

export async function runCmsSnapshot(args: string[], env: NodeJS.ProcessEnv = process.env): Promise<void> {
  if (args.length !== 2 || args[0] !== '--out' || !args[1] || args[1].startsWith('--')) {
    throw new Error('使用方法: npm run cms:snapshot -- --out snapshot');
  }
  const directory = resolve(args[1]);
  if (existsSync(directory)) throw new Error('書出し先が既に存在します。別のディレクトリを指定してください。');
  if (!env.EMDASH_BASE_URL || !env.EMDASH_API_TOKEN) throw new Error('EMDASH_BASE_URLとEMDASH_API_TOKENが必要です。');
  const rows = await listExistingCmsRows({ origin: env.EMDASH_BASE_URL, token: env.EMDASH_API_TOKEN }, 'all');
  mkdirSync(directory, { recursive: true });
  const counts: Record<string, Record<string, number>> = {};
  for (const collection of catalogCollections) {
    const columns = [...csvColumns[collection], 'cms_status'];
    counts[collection] = {};
    const lines = [columns.join(',')];
    for (const entry of rows[collection]) {
      const status = String((entry as { status?: unknown }).status ?? '');
      counts[collection][status] = (counts[collection][status] ?? 0) + 1;
      const record = toCatalogRecord(collection, entry.data);
      lines.push([...csvColumns[collection].map(column => cell(record[column])), cell(status)].join(','));
    }
    writeFileSync(resolve(directory, `${collection}.csv`), lines.join('\r\n') + '\r\n', { flag: 'wx' });
  }
  const meta = { exported_at: new Date().toISOString(), source: env.EMDASH_BASE_URL, counts };
  writeFileSync(resolve(directory, 'meta.json'), JSON.stringify(meta, null, 2) + '\n', { flag: 'wx' });
  console.log(`CMSスナップショット書出し完了: ${JSON.stringify(counts)}`);
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  runCmsSnapshot(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
