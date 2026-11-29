#!/usr/bin/env node
// GA4（Google アナリティクス 4）のアクセスを集計し、ダッシュボードの DB（analytics コレクション）に入れる JSON を書き出す。
//
//   node tools/analytics/fetch-ga4.mjs [出力先（既定: tools/analytics/out）]
//
// 認証は google-auth.mjs（ログイン時に「Google アナリティクス」の参照を許可しておく）。
// プロパティは GA4_PROPERTY_ID（数字）で指定するか、未指定なら .env.production の測定 ID（G-…）を持つプロパティを
// Google Analytics Admin API で探す。Google Cloud で「Google Analytics Data API」と「Google Analytics Admin API」を有効にしておく。
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { accessToken } from './google-auth.mjs';

const OUT = path.resolve(process.argv[2] || 'tools/analytics/out');
const PERIODS = [7, 28, 90];
const PAGE_LIMIT = 3000;
const SRC_LIMIT = 500;
const DOC_BYTES = 240_000;
// 購入につながるクリック（サイトの src/scripts/analytics.ts が送るイベント）
const STORE_EVENTS = ['affiliate_click', 'mall_click'];
const EVENTS = ['tv_search', 'tv_result_click', 'compatibility_view', 'affiliate_click', 'mall_click'];

const ymd = (d) => d.toISOString().slice(0, 10);
const addDays = (s, n) => { const d = new Date(`${s}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return ymd(d); };
const clean = (s) => String(s).replace(/[\t\r\n]+/g, ' ');
const r4 = (x) => Math.round(x * 1e4) / 1e4;

function apiError(api, res, j, auth) {
  const msg = j.error?.message || res.status;
  if (res.status === 403 && /has not been used|is disabled|SERVICE_DISABLED/i.test(JSON.stringify(j))) {
    return new Error(`${api} が有効になっていません。Google Cloud の「API とサービス」→「ライブラリ」で有効にしてください（${msg}）。`);
  }
  if (res.status === 403 && /insufficient.*scope|ACCESS_TOKEN_SCOPE_INSUFFICIENT/i.test(JSON.stringify(j))) {
    return new Error(`Google アナリティクスの参照が許可されていません。node tools/analytics/google-login.mjs でログインし直し、「Google アナリティクス」にチェックを入れてください。`);
  }
  if (res.status === 403) return new Error(`GA4 の権限がありません（${msg}）。${auth.who} がプロパティの閲覧者以上か確認してください。`);
  return new Error(`${api} エラー（${msg}）`);
}

async function get(auth, url) {
  const res = await fetch(url, { headers: { authorization: `Bearer ${auth.token}` } });
  const j = await res.json();
  if (!res.ok) throw apiError('Google Analytics Admin API', res, j, auth);
  return j;
}

async function measurementId() {
  if (process.env.GA4_MEASUREMENT_ID) return process.env.GA4_MEASUREMENT_ID;
  try {
    const env = await readFile(path.resolve('.env.production'), 'utf8');
    return env.match(/^PUBLIC_GA4_MEASUREMENT_ID=(G-[A-Z0-9]+)/m)?.[1] || '';
  } catch { return ''; }
}

// 測定 ID のウェブストリームを持つプロパティを探す
async function findProperty(auth, mid) {
  const props = [];
  let token = '';
  do {
    const j = await get(auth, `https://analyticsadmin.googleapis.com/v1beta/accountSummaries?pageSize=200${token ? `&pageToken=${token}` : ''}`);
    for (const a of j.accountSummaries || []) for (const p of a.propertySummaries || []) props.push({ id: p.property.split('/')[1], name: p.displayName });
    token = j.nextPageToken || '';
  } while (token);
  if (!props.length) throw new Error(`${auth.who} が見られる GA4 プロパティがありません。`);
  for (const p of props) {
    const j = await get(auth, `https://analyticsadmin.googleapis.com/v1beta/properties/${p.id}/dataStreams`);
    if ((j.dataStreams || []).some((s) => s.webStreamData?.measurementId === mid)) return p;
  }
  throw new Error(`測定 ID ${mid} のプロパティが見つかりません（見られるのは ${props.map((p) => `${p.name}(${p.id})`).join(', ')}）。GA4_PROPERTY_ID に数字の ID を入れてください。`);
}

async function report(auth, property, body) {
  const res = await fetch(`https://analyticsdata.googleapis.com/v1beta/properties/${property}:runReport`, {
    method: 'POST',
    headers: { authorization: `Bearer ${auth.token}`, 'content-type': 'application/json' },
    body: JSON.stringify({ keepEmptyRows: false, ...body }),
  });
  const j = await res.json();
  if (!res.ok) throw apiError('Google Analytics Data API', res, j, auth);
  const dims = (j.dimensionHeaders || []).map((h) => h.name), mets = (j.metricHeaders || []).map((h) => h.name);
  return (j.rows || []).map((r) => {
    const o = {};
    dims.forEach((d, i) => { o[d] = r.dimensionValues[i].value; });
    mets.forEach((m, i) => { o[m] = Number(r.metricValues[i].value); });
    return o;
  });
}

const storeFilter = { filter: { fieldName: 'eventName', inListFilter: { values: STORE_EVENTS } } };

function tsvDoc(cols, rows, extra) {
  let n = rows.length, doc;
  for (;;) {
    doc = { ...extra, cols: cols.join('\t'), rows: rows.slice(0, n).map((r) => r.join('\t')).join('\n'), count: n, total_rows: rows.length };
    if (Buffer.byteLength(JSON.stringify(doc)) <= DOC_BYTES || n === 0) return doc;
    n = Math.floor(n * 0.9);
  }
}

// 指標の表（今期）＋ストアへのクリック＋前期の主指標を1行にまとめる
function table(keyOf, cur, store, prev, metrics, prevMetric) {
  const m = new Map();
  const row = (k) => m.get(k) || (m.set(k, { key: k, store: 0, prev: 0, ...Object.fromEntries(metrics.map((x) => [x, 0])) }), m.get(k));
  for (const r of cur) { const o = row(keyOf(r)); for (const x of metrics) o[x] += r[x]; }
  for (const r of store) row(keyOf(r)).store += r.eventCount;
  for (const r of prev) row(keyOf(r)).prev += r[prevMetric];
  return [...m.values()].sort((a, b) => b[metrics[0]] - a[metrics[0]] || b.prev - a.prev);
}

async function main() {
  const auth = await accessToken();
  if (auth.kind === 'oauth' && auth.scope && !auth.scope.includes('analytics.readonly')) {
    throw new Error('Google アナリティクスの参照が許可されていません。node tools/analytics/google-login.mjs でログインし直し、「Google アナリティクス」にチェックを入れてください。');
  }
  const mid = await measurementId();
  let property = process.env.GA4_PROPERTY_ID, propertyName = '';
  if (!property) {
    if (!mid) throw new Error('GA4_PROPERTY_ID も .env.production の PUBLIC_GA4_MEASUREMENT_ID もありません。');
    const p = await findProperty(auth, mid);
    property = p.id; propertyName = p.name;
  }
  const through = ymd(new Date(Date.now() + 9 * 3600e3 - 86400e3)); // 日本時間の昨日
  const R = (n, back = 0) => ({ startDate: addDays(through, -n * (back + 1) + 1), endDate: addDays(through, -n * back) });

  const docs = {};
  // 日別×チャネル（90日比較できるよう 180 日）
  const daily = await report(auth, property, {
    dateRanges: [R(180)], dimensions: [{ name: 'date' }, { name: 'sessionDefaultChannelGroup' }],
    metrics: [{ name: 'sessions' }, { name: 'activeUsers' }, { name: 'screenPageViews' }], limit: 100000,
  });
  const iso = (d) => `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6, 8)}`;
  daily.sort((a, b) => a.date.localeCompare(b.date) || b.sessions - a.sessions);
  docs.ga_daily = tsvDoc(['date', 'channel', 'sessions', 'users', 'views'],
    daily.map((r) => [iso(r.date), clean(r.sessionDefaultChannelGroup), r.sessions, r.activeUsers, r.screenPageViews]), {});

  const totals = {}, events = {}, devices = {};
  const TOTAL_M = ['sessions', 'activeUsers', 'newUsers', 'screenPageViews', 'engagedSessions', 'userEngagementDuration'];
  for (const n of PERIODS) {
    const cur = R(n), prev = R(n, 1);
    const q = (range, body) => report(auth, property, { dateRanges: [range], ...body });
    const [tc, tp, ec, ep, dc, dp, chc, chs, chp, sc, ss, sp, lc, ls, lp, pc, ps, pp] = await Promise.all([
      q(cur, { metrics: TOTAL_M.map((name) => ({ name })) }),
      q(prev, { metrics: TOTAL_M.map((name) => ({ name })) }),
      q(cur, { dimensions: [{ name: 'eventName' }], metrics: [{ name: 'eventCount' }], dimensionFilter: { filter: { fieldName: 'eventName', inListFilter: { values: EVENTS } } } }),
      q(prev, { dimensions: [{ name: 'eventName' }], metrics: [{ name: 'eventCount' }], dimensionFilter: { filter: { fieldName: 'eventName', inListFilter: { values: EVENTS } } } }),
      q(cur, { dimensions: [{ name: 'deviceCategory' }], metrics: [{ name: 'sessions' }, { name: 'engagedSessions' }] }),
      q(prev, { dimensions: [{ name: 'deviceCategory' }], metrics: [{ name: 'sessions' }] }),
      q(cur, { dimensions: [{ name: 'sessionDefaultChannelGroup' }], metrics: [{ name: 'sessions' }, { name: 'activeUsers' }, { name: 'engagedSessions' }, { name: 'screenPageViews' }] }),
      q(cur, { dimensions: [{ name: 'sessionDefaultChannelGroup' }], metrics: [{ name: 'eventCount' }], dimensionFilter: storeFilter }),
      q(prev, { dimensions: [{ name: 'sessionDefaultChannelGroup' }], metrics: [{ name: 'sessions' }] }),
      q(cur, { dimensions: [{ name: 'sessionSourceMedium' }], metrics: [{ name: 'sessions' }, { name: 'activeUsers' }, { name: 'engagedSessions' }], limit: SRC_LIMIT, orderBys: [{ metric: { metricName: 'sessions' }, desc: true }] }),
      q(cur, { dimensions: [{ name: 'sessionSourceMedium' }], metrics: [{ name: 'eventCount' }], dimensionFilter: storeFilter, limit: SRC_LIMIT }),
      q(prev, { dimensions: [{ name: 'sessionSourceMedium' }], metrics: [{ name: 'sessions' }], limit: SRC_LIMIT, orderBys: [{ metric: { metricName: 'sessions' }, desc: true }] }),
      q(cur, { dimensions: [{ name: 'landingPage' }], metrics: [{ name: 'sessions' }, { name: 'activeUsers' }, { name: 'engagedSessions' }], limit: PAGE_LIMIT, orderBys: [{ metric: { metricName: 'sessions' }, desc: true }] }),
      q(cur, { dimensions: [{ name: 'landingPage' }], metrics: [{ name: 'eventCount' }], dimensionFilter: storeFilter, limit: PAGE_LIMIT }),
      q(prev, { dimensions: [{ name: 'landingPage' }], metrics: [{ name: 'sessions' }], limit: PAGE_LIMIT, orderBys: [{ metric: { metricName: 'sessions' }, desc: true }] }),
      q(cur, { dimensions: [{ name: 'pagePath' }], metrics: [{ name: 'screenPageViews' }, { name: 'activeUsers' }, { name: 'userEngagementDuration' }], limit: PAGE_LIMIT, orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }] }),
      q(cur, { dimensions: [{ name: 'pagePath' }], metrics: [{ name: 'eventCount' }], dimensionFilter: storeFilter, limit: PAGE_LIMIT }),
      q(prev, { dimensions: [{ name: 'pagePath' }], metrics: [{ name: 'screenPageViews' }], limit: PAGE_LIMIT, orderBys: [{ metric: { metricName: 'screenPageViews' }, desc: true }] }),
    ]);
    const tot = (rows) => Object.fromEntries(TOTAL_M.map((m) => [m, rows[0]?.[m] || 0]));
    totals[n] = { cur: tot(tc), prev: tot(tp) };
    events[n] = Object.fromEntries(EVENTS.map((e) => [e, { cur: ec.find((r) => r.eventName === e)?.eventCount || 0, prev: ep.find((r) => r.eventName === e)?.eventCount || 0 }]));
    devices[n] = Object.fromEntries(['mobile', 'desktop', 'tablet'].map((d) => {
      const c = dc.find((r) => r.deviceCategory === d), p = dp.find((r) => r.deviceCategory === d);
      return [d, { sessions: c?.sessions || 0, engaged: c?.engagedSessions || 0, prev_sessions: p?.sessions || 0 }];
    }));
    const range = { cur, prev };
    const sesCols = ['key', 'sessions', 'users', 'engaged', 'store', 'prev_sessions'];
    const sesRow = (r) => [clean(r.key), r.sessions, r.activeUsers, r.engagedSessions, r.store, r.prev];
    const SES_M = ['sessions', 'activeUsers', 'engagedSessions'];
    docs[`ga_ch${n}`] = tsvDoc(sesCols, table((r) => r.sessionDefaultChannelGroup, chc, chs, chp, [...SES_M, 'screenPageViews'], 'sessions').map(sesRow), { period: n, range });
    docs[`ga_src${n}`] = tsvDoc(sesCols, table((r) => r.sessionSourceMedium, sc, ss, sp, SES_M, 'sessions').map(sesRow), { period: n, range, cur_capped: sc.length >= SRC_LIMIT });
    docs[`ga_lp${n}`] = tsvDoc(sesCols, table((r) => r.landingPage, lc, ls, lp, SES_M, 'sessions').map(sesRow), { period: n, range, cur_capped: lc.length >= PAGE_LIMIT });
    docs[`ga_pg${n}`] = tsvDoc(['key', 'views', 'users', 'engagement_sec', 'store', 'prev_views'],
      table((r) => r.pagePath, pc, ps, pp, ['screenPageViews', 'activeUsers', 'userEngagementDuration'], 'screenPageViews')
        .map((r) => [clean(r.key), r.screenPageViews, r.activeUsers, Math.round(r.userEngagementDuration), r.store, r.prev]),
      { period: n, range, cur_capped: pc.length >= PAGE_LIMIT });
  }

  docs.ga_meta = {
    source: 'ga4', property, property_name: propertyName, measurement_id: mid, fetched_at: new Date().toISOString(),
    data_through: through, periods: PERIODS, store_events: STORE_EVENTS, totals, events, devices,
  };

  await mkdir(OUT, { recursive: true });
  for (const [id, doc] of Object.entries(docs)) await writeFile(path.join(OUT, `${id}.json`), JSON.stringify(doc));
  const sizes = Object.entries(docs).map(([id, d]) => `${id} ${(Buffer.byteLength(JSON.stringify(d)) / 1024).toFixed(0)}KB${d.count !== undefined && d.count < d.total_rows ? `（${d.total_rows}行中${d.count}行）` : ''}`);
  console.log(`GA4 プロパティ ${propertyName || property}：${through} までのデータを ${OUT} に書き出しました`);
  console.log(sizes.join('\n'));
  const t = totals[28];
  console.log(`直近28日：セッション ${t.cur.sessions}・ユーザー ${t.cur.activeUsers}・表示 ${t.cur.screenPageViews}`);
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
