#!/usr/bin/env node
// Search Console の検索パフォーマンスを集計し、ダッシュボードの DB（analytics コレクション）に入れる JSON を書き出す。
//
//   node tools/analytics/fetch-search-console.mjs [出力先（既定: tools/analytics/out）]
//
// 認証は google-auth.mjs（自分の Google アカウントでのログイン、またはサービスアカウントの鍵）。
// 鍵・トークンは Git に入れず、PC の %USERPROFILE%\.tv-fit\ に置く。
// プロパティは既定で sc-domain:tv-fit.com（SC_SITE_URL で変更可。URL プレフィックスなら https://tv-fit.com/）。
import { writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { accessToken } from './google-auth.mjs';

const OUT = path.resolve(process.argv[2] || 'tools/analytics/out');
const SITE = process.env.SC_SITE_URL || 'sc-domain:tv-fit.com';
const PERIODS = [7, 28, 90];
const QUERY_LIMIT = 1000;    // キーワードは期間ごとに上位1000件
const PAGE_LIMIT = 3000;     // ページは期間ごとに上位3000件
const DOC_BYTES = 240_000;   // DB の1文書は 256KiB まで。余裕を見て切り詰める

async function query(auth, body) {
  const url = `https://searchconsole.googleapis.com/webmasters/v3/sites/${encodeURIComponent(SITE)}/searchAnalytics/query`;
  const rows = [];
  for (let startRow = 0; ; startRow += 25000) {
    const res = await fetch(url, {
      method: 'POST',
      headers: { authorization: `Bearer ${auth.token}`, 'content-type': 'application/json' },
      body: JSON.stringify({ type: 'web', dataState: 'final', ...body, rowLimit: Math.min(body.rowLimit || 25000, 25000), startRow }),
    });
    const j = await res.json();
    if (!res.ok) {
      const msg = j.error?.message || res.status;
      if (res.status === 403 && /has not been used|is disabled|SERVICE_DISABLED/i.test(JSON.stringify(j))) throw new Error(`Google Search Console API が有効になっていません。Google Cloud の「API とサービス」→「ライブラリ」で有効にしてください（${msg}）。`);
      if (res.status === 403) throw new Error(`Search Console の権限がありません（${msg}）。${auth.who} が ${SITE} のユーザーになっているか確認してください。`);
      throw new Error(`Search Console API エラー（${msg}）`);
    }
    rows.push(...(j.rows || []));
    if (!j.rows || j.rows.length < 25000 || (body.rowLimit && rows.length >= body.rowLimit)) break;
  }
  return rows;
}

const ymd = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return ymd(d); };
const clean = (s) => String(s).replace(/[\t\r\n]+/g, ' ');
const r1 = (x) => Math.round(x * 10) / 10;
// tv-fit.com の URL はパスだけにして容量を減らす（別ホストはそのまま）
const pathOf = (url) => { try { const u = new URL(url); return /(^|\.)tv-fit\.com$/.test(u.hostname) ? decodeURI(u.pathname) : url; } catch { return url; } };

// 行は TSV 文字列で持つ（DB の入れ子配列を避け、容量も小さくする）
function tsvDoc(cols, rows, extra) {
  let n = rows.length, doc;
  for (;;) {
    doc = { ...extra, cols: cols.join('\t'), rows: rows.slice(0, n).map((r) => r.join('\t')).join('\n'), count: n, total_rows: rows.length };
    if (Buffer.byteLength(JSON.stringify(doc)) <= DOC_BYTES || n === 0) return doc;
    n = Math.floor(n * 0.9);
  }
}

// 今期と前期を1つの表にまとめる（前期にだけある行も残し、下落を見られるようにする）
function merge(cur, prev, keyOf = (k) => k) {
  const m = new Map();
  for (const r of cur) { const k = keyOf(r.keys[0]); m.set(k, [clean(k), r.clicks, r.impressions, r1(r.position), 0, 0, '']); }
  for (const r of prev) {
    const k = keyOf(r.keys[0]), row = m.get(k) || [clean(k), 0, 0, '', 0, 0, ''];
    row[4] = r.clicks; row[5] = r.impressions; row[6] = r1(r.position);
    m.set(k, row);
  }
  return [...m.values()].sort((a, b) => b[1] - a[1] || b[2] - a[2] || b[4] - a[4]);
}

async function main() {
  const auth = await accessToken();
  const end = ymd(new Date(Date.now() + 9 * 3600e3 - 86400e3)); // 日本時間の昨日
  const daily = await query(auth, { startDate: addDays(end, -485), endDate: end, dimensions: ['date'] });
  if (!daily.length) throw new Error(`${SITE} の検索データがありません。プロパティ名（SC_SITE_URL）を確認してください。`);
  daily.sort((a, b) => a.keys[0].localeCompare(b.keys[0]));
  const through = daily.at(-1).keys[0];

  const docs = {};
  docs.sc_daily = tsvDoc(['date', 'clicks', 'impressions', 'position'], daily.map((r) => [r.keys[0], r.clicks, r.impressions, r1(r.position)]), {});

  const devices = {};
  for (const n of PERIODS) {
    const cur = { startDate: addDays(through, -n + 1), endDate: through };
    const prev = { startDate: addDays(through, -2 * n + 1), endDate: addDays(through, -n) };
    const range = { cur, prev };
    const [qc, qp, pc, pp, dc, dp] = await Promise.all([
      query(auth, { ...cur, dimensions: ['query'], rowLimit: QUERY_LIMIT }),
      query(auth, { ...prev, dimensions: ['query'], rowLimit: QUERY_LIMIT }),
      query(auth, { ...cur, dimensions: ['page'], rowLimit: PAGE_LIMIT }),
      query(auth, { ...prev, dimensions: ['page'], rowLimit: PAGE_LIMIT }),
      query(auth, { ...cur, dimensions: ['device'] }),
      query(auth, { ...prev, dimensions: ['device'] }),
    ]);
    const cols = ['key', 'clicks', 'impressions', 'position', 'prev_clicks', 'prev_impressions', 'prev_position'];
    docs[`sc_q${n}`] = tsvDoc(cols, merge(qc, qp), { period: n, range, cur_capped: qc.length >= QUERY_LIMIT });
    docs[`sc_p${n}`] = tsvDoc(cols, merge(pc, pp, pathOf), { period: n, range, cur_capped: pc.length >= PAGE_LIMIT });
    devices[n] = Object.fromEntries(['DESKTOP', 'MOBILE', 'TABLET'].map((d) => {
      const c = dc.find((r) => r.keys[0] === d), p = dp.find((r) => r.keys[0] === d);
      return [d.toLowerCase(), { clicks: c?.clicks || 0, impressions: c?.impressions || 0, prev_clicks: p?.clicks || 0, prev_impressions: p?.impressions || 0 }];
    }));
  }

  // ページ別のキーワード（直近28日）
  const qp = await query(auth, { startDate: addDays(through, -27), endDate: through, dimensions: ['page', 'query'], rowLimit: 3000 });
  qp.sort((a, b) => b.clicks - a.clicks || b.impressions - a.impressions);
  docs.sc_pq28 = tsvDoc(['page', 'query', 'clicks', 'impressions', 'position'], qp.map((r) => [clean(pathOf(r.keys[0])), clean(r.keys[1]), r.clicks, r.impressions, r1(r.position)]), { period: 28 });

  docs.sc_meta = { source: 'search_console', site: SITE, fetched_at: new Date().toISOString(), data_through: through, periods: PERIODS, devices };

  await mkdir(OUT, { recursive: true });
  for (const [id, doc] of Object.entries(docs)) await writeFile(path.join(OUT, `${id}.json`), JSON.stringify(doc));
  const sizes = Object.entries(docs).map(([id, d]) => `${id} ${(Buffer.byteLength(JSON.stringify(d)) / 1024).toFixed(0)}KB${d.count !== undefined && d.count < d.total_rows ? `（${d.total_rows}行中${d.count}行）` : ''}`);
  console.log(`Search Console ${SITE}：${through} までのデータを ${OUT} に書き出しました`);
  console.log(sizes.join('\n'));
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
