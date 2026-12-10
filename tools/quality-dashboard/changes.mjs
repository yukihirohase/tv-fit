// ダッシュボード「自動化」タブ用：直近の main の履歴から、追加したテレビと変わった適合情報を集める。
//
// main の first-parent の各コミット（多くは PR のスカッシュマージ）について、
// data/televisions.csv と data/compatibility.csv を1つ前と比べる。
// 日付はコミットの日時（＝マージした日時）。出力は changes.json（容量を抑えるため行は配列）。
import { execFileSync } from 'node:child_process';
import { parse } from 'csv-parse/sync';

const FILES = { tv: 'data/televisions.csv', cp: 'data/compatibility.csv' };
const CP_FIELDS = ['status', 'evidence_type', 'evidence_url', 'checked_at', 'notes'];

export function buildChanges({ root, ref = 'origin/main', days = 31 }) {
  const git = (args, big) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: big ? 256 * 1024 * 1024 : 16 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
  const since = new Date(Date.now() - days * 86400000);
  const log = git(['log', '--first-parent', '--reverse', `--since=${since.toISOString()}`, '--format=%H%x09%cI%x09%s', ref, '--', FILES.tv, FILES.cp]).trim();
  const commits = log ? log.split('\n').map(line => { const [sha, date, ...s] = line.split('\t'); return { sha, date, subject: s.join('\t') }; }) : [];

  // ファイルの版（blob）ごとに1回だけ読む。直前に読んだ2版だけ手元に残す
  const cache = new Map();
  const blobOf = (rev, file) => { try { return git(['rev-parse', `${rev}:${file}`]).trim(); } catch { return null; } };
  const rowsOf = (blob, keyFn) => {
    if (!blob) return new Map();
    if (cache.has(blob)) return cache.get(blob);
    const map = new Map(parse(git(['cat-file', 'blob', blob], true), { columns: true, bom: true, skip_empty_lines: true }).map(r => [keyFn(r), r]));
    cache.set(blob, map);
    while (cache.size > 4) cache.delete(cache.keys().next().value);
    return map;
  };
  const tvKey = r => r.id, cpKey = r => `${r.television_id}|${r.stand_id}`;

  const out = { generated_at: new Date().toISOString(), since: since.toISOString(), ref, commits: [], tv: [], cp: [] };
  for (const c of commits) {
    const ci = out.commits.length;
    let touched = false;
    // テレビ：新しく増えた行
    const tvNew = blobOf(c.sha, FILES.tv), tvOld = blobOf(`${c.sha}^`, FILES.tv);
    if (tvNew !== tvOld) {
      const a = rowsOf(tvOld, tvKey), b = rowsOf(tvNew, tvKey);
      for (const [id, r] of b) if (!a.has(id)) {
        out.tv.push([ci, id, r.manufacturer, r.model, r.screen_inches, r.release_date, r.weight_kg, r.vesa_width_mm, r.vesa_height_mm]);
        touched = true;
      }
    }
    // 適合情報：追加・変更・削除
    const cpNew = blobOf(c.sha, FILES.cp), cpOld = blobOf(`${c.sha}^`, FILES.cp);
    if (cpNew !== cpOld) {
      const a = rowsOf(cpOld, cpKey), b = rowsOf(cpNew, cpKey);
      for (const [k, r] of b) {
        const o = a.get(k);
        if (!o) { out.cp.push([ci, 'added', r.television_id, r.stand_id, '', r.status, '']); touched = true; continue; }
        const changed = CP_FIELDS.filter(f => (o[f] ?? '').trim() !== (r[f] ?? '').trim());
        if (changed.length) { out.cp.push([ci, 'changed', r.television_id, r.stand_id, o.status, r.status, changed.join(';')]); touched = true; }
      }
      for (const [k, o] of a) if (!b.has(k)) { out.cp.push([ci, 'removed', o.television_id, o.stand_id, o.status, '', '']); touched = true; }
    }
    if (touched) {
      const pr = (c.subject.match(/\(#(\d+)\)\s*$/) || c.subject.match(/pull request #(\d+)/) || [])[1];
      out.commits.push({ sha: c.sha.slice(0, 7), date: c.date, subject: c.subject, pr: pr ? Number(pr) : null });
    }
  }
  return out;
}
