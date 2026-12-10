#!/usr/bin/env node
// バリューコマースの注文別レポートAPI（アフィリエイトサイト向け v3）から注文と報酬を取り、
// ダッシュボードの DB（analytics コレクション）に入れる JSON を書き出す。
//
//   node tools/analytics/fetch-valuecommerce.mjs [出力先（既定: tools/analytics/out）]
//
// 認証キー（管理画面「ツール」→「レポートAPI」で発行する CLIENT_KEY / CLIENT_SECRET）は Git に入れず、
// PC の %USERPROFILE%\.tv-fit\valuecommerce-report.json に {"client_key": "...", "client_secret": "..."} で置く。
// 環境変数 VC_REPORT_CLIENT_KEY / VC_REPORT_CLIENT_SECRET があればそちらを使う。
// 仕様：https://pub-docs.valuecommerce.ne.jp/docs/as-77-token-api ・ /docs/as-78-order-report-api/
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const OUT = path.resolve(process.argv[2] || 'tools/analytics/out');
const KEY_FILE = path.join(os.homedir(), '.tv-fit', 'valuecommerce-report.json');
const API = 'https://api.valuecommerce.com';
const MONTHS = 25;          // API が参照できるのは今月と過去24か月
const WINDOW_MONTHS = 5;    // 1回の期間は6か月まで。余裕を見て5か月ずつ
const LIMIT = 1000;
const DOC_BYTES = 240_000;  // DB の1文書は 256KiB まで
// detail（商品）は field で指定したときだけ返るので、使う列を明示する
const FIELDS = 'clickDate,orderDate,approvalDate,transactionOid,merchantName,programName,itemQuantity,itemPriceTotal,affilPaymentNet,affilPaymentTax,affilPayment,approvalStatus,approvalDeadline,device,updDate,detail';
const STATUS = { P: 'pending', A: 'approved', C: 'rejected', I: 'billed' };

async function credentials() {
  if (process.env.VC_REPORT_CLIENT_KEY && process.env.VC_REPORT_CLIENT_SECRET) {
    return { key: process.env.VC_REPORT_CLIENT_KEY, secret: process.env.VC_REPORT_CLIENT_SECRET };
  }
  let j;
  try { j = JSON.parse(await readFile(KEY_FILE, 'utf8')); } catch (e) {
    if (e.code === 'ENOENT') throw new Error(`認証キーがありません。バリューコマースの管理画面「ツール」→「レポートAPI」で発行し、${KEY_FILE} に {"client_key": "...", "client_secret": "..."} の形で保存してください。`);
    throw new Error(`${KEY_FILE} を JSON として読めません（${e.message}）。`);
  }
  const key = String(j.client_key || '').trim(), secret = String(j.client_secret || '').trim();
  if (!key || !secret) throw new Error(`${KEY_FILE} の client_key と client_secret を入れてください。`);
  return { key, secret };
}

async function getJson(url, token) {
  const res = await fetch(url, { headers: { authorization: `Bearer ${token}`, accept: 'application/json' } });
  const text = await res.text();
  let j;
  try { j = JSON.parse(text); } catch { throw new Error(`バリューコマース API の応答を読めません（HTTP ${res.status}）`); }
  if (!res.ok || j.error) {
    const code = j.error || res.status, desc = j.error_description ? `：${j.error_description}` : '';
    if (code === 'invalid_credential') throw new Error(`認証キーが正しくありません（${code}${desc}）。管理画面「ツール」→「レポートAPI」の CLIENT_KEY と CLIENT_SECRET を確かめてください。`);
    if (code === 'locked') throw new Error(`リクエストが多すぎて30分間ロックされています（${code}）。時間をおいて実行してください。`);
    throw new Error(`バリューコマース API エラー（${code}${desc}）`);
  }
  return j;
}

// 応答のどこにあっても bearer_token を拾う（仕様書の入れ子の書き方が曖昧なため）
function findToken(o) {
  if (!o || typeof o !== 'object') return null;
  if (typeof o.bearer_token === 'string') return o.bearer_token;
  for (const v of Object.values(o)) { const t = findToken(v); if (t) return t; }
  return null;
}

async function token({ key, secret }) {
  const signature = Buffer.from(`${key}|${secret}`).toString('base64');
  const j = await getJson(`${API}/auth/v1/affiliate/token/?grant_type=client_credentials`, signature);
  const t = findToken(j);
  if (!t) throw new Error('トークン取得APIの応答に bearer_token がありません。');
  return t;
}

const ymd = (d) => d.toISOString().slice(0, 10);
const jstToday = () => ymd(new Date(Date.now() + 9 * 3600_000));
const day = (v) => (v ? String(v).slice(0, 10) : '');
const clean = (v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ').trim();
const num = (v) => (v === null || v === undefined || v === '' ? '' : Number(v));

async function fetchRange(tok, from, to) {
  const rows = [];
  for (let offset = 0; ; ) {
    const q = new URLSearchParams({ criteria: 'o', from_date: from, to_date: to, approval_status: 'p,a,c,i', limit: String(LIMIT), offset: String(offset), sort: 'orderDate', field: FIELDS });
    const j = await getJson(`${API}/report/v3/affiliate/transaction/?${q}`, tok);
    const rs = j.resultSet || {}, got = Array.isArray(rs.rowData) ? rs.rowData : [];
    rows.push(...got);
    const next = Number(rs.responseInfo?.nextOffset);
    if (!got.length || !Number.isFinite(next) || next < 0 || next <= offset) break;
    offset = next;
  }
  return rows;
}

async function main() {
  const tok = await token(await credentials());
  const today = jstToday();
  const [y, m] = today.split('-').map(Number);
  const start = new Date(Date.UTC(y, m - 1 - (MONTHS - 1), 1));
  const raw = [];
  for (let s = start; ymd(s) <= today; ) {
    const e = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + WINDOW_MONTHS, 0));
    const to = ymd(e) < today ? ymd(e) : today;
    raw.push(...await fetchRange(tok, ymd(s), to));
    s = new Date(Date.UTC(s.getUTCFullYear(), s.getUTCMonth() + WINDOW_MONTHS, 1));
  }

  const seen = new Set();
  const rows = [];
  for (const r of raw) {
    const id = clean(r.transactionOid);
    if (id && seen.has(id)) continue;
    seen.add(id);
    // detail は {items: {item: {...} または [...]}} の形
    const raw = r.detail?.items?.item ?? r.detail?.item ?? r.detail;
    const detail = (Array.isArray(raw) ? raw : raw && typeof raw === 'object' ? [raw] : []).filter((d) => d && typeof d === 'object');
    const items = detail.map((d) => clean(d.itemName)).filter(Boolean);
    rows.push([
      id, day(r.orderDate), day(r.clickDate), day(r.approvalDate), STATUS[String(r.approvalStatus || '').toUpperCase()] || clean(r.approvalStatus).toLowerCase(),
      clean(r.merchantName), clean(r.programName), items.join(' / ').slice(0, 300), detail.map((d) => clean(d.itemId || d.productId)).filter(Boolean).join(' / ').slice(0, 120),
      num(r.itemQuantity), num(r.itemPriceTotal), num(r.affilPayment), num(r.affilPaymentNet), clean(r.device), num(r.approvalDeadline),
    ]);
  }
  rows.sort((a, b) => (b[1] > a[1] ? 1 : b[1] < a[1] ? -1 : 0));
  const cols = ['id', 'order_date', 'click_date', 'approval_date', 'status', 'merchant', 'program', 'items', 'item_ids', 'quantity', 'sales', 'reward', 'reward_net', 'device', 'deadline_days'];

  let n = rows.length, doc;
  for (;;) {
    doc = { cols: cols.join('\t'), rows: rows.slice(0, n).map((r) => r.join('\t')).join('\n'), count: n, total_rows: rows.length };
    if (Buffer.byteLength(JSON.stringify(doc)) <= DOC_BYTES || n === 0) break;
    n = Math.floor(n * 0.9);
  }
  const meta = { source: 'valuecommerce', api: 'report/v3/affiliate/transaction', criteria: 'order_date', fetched_at: new Date().toISOString(), from: ymd(start), through: today, orders: rows.length };

  await mkdir(OUT, { recursive: true });
  await writeFile(path.join(OUT, 'vc_orders.json'), JSON.stringify(doc));
  await writeFile(path.join(OUT, 'vc_meta.json'), JSON.stringify(meta));
  console.log(`バリューコマース：${meta.from}〜${today} の注文 ${rows.length} 件を ${OUT} に書き出しました（vc_orders ${(Buffer.byteLength(JSON.stringify(doc)) / 1024).toFixed(0)}KB${n < rows.length ? `、新しい ${n} 件まで` : ''}）`);
}

main().catch((e) => { console.error(e.message || e); process.exit(1); });
