// Google API の認証（ダッシュボード用の集計スクリプトで共通）。
//
// 次のどちらかを使う（鍵・トークンは PC の %USERPROFILE%\.tv-fit\ にだけ置く。Git やチャットに書かない）:
//   1. 自分の Google アカウントでログイン（OAuth、おすすめ）
//      google-oauth-client.json … Google Auth Platform で作った「デスクトップ アプリ」のクライアント
//      google-oauth-token.json  … `node tools/analytics/google-login.mjs` で作る（読み取り専用の更新トークン）
//   2. サービスアカウントの鍵 google-service-account.json（組織ポリシーで鍵を作れない場合は使えない）
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { createSign } from 'node:crypto';
import { homedir } from 'node:os';
import path from 'node:path';

export const SECRET_DIR = process.env.TV_FIT_SECRET_DIR || path.join(homedir(), '.tv-fit');
export const OAUTH_CLIENT = path.join(SECRET_DIR, 'google-oauth-client.json');
export const OAUTH_TOKEN = path.join(SECRET_DIR, 'google-oauth-token.json');
export const SERVICE_ACCOUNT = process.env.GOOGLE_APPLICATION_CREDENTIALS || path.join(SECRET_DIR, 'google-service-account.json');
// 読み取り専用。GA4 も同じログインで読めるようにしておく
export const SCOPES = ['https://www.googleapis.com/auth/webmasters.readonly', 'https://www.googleapis.com/auth/analytics.readonly'];
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

const readJson = async (p) => JSON.parse(await readFile(p, 'utf8'));
const exists = async (p) => { try { await readFile(p); return true; } catch { return false; } };

export async function oauthClient() {
  let j;
  try { j = await readJson(OAUTH_CLIENT); }
  catch (e) { throw new Error(`OAuth クライアントを読めません: ${OAUTH_CLIENT}（${e.code || e.message}）。Google Auth Platform で「デスクトップ アプリ」のクライアントを作り、JSON をここに保存してください。`); }
  const c = j.installed || j.web || j;
  if (!c.client_id || !c.client_secret) throw new Error(`${OAUTH_CLIENT} に client_id・client_secret がありません。「デスクトップ アプリ」のクライアントの JSON を保存してください。`);
  return { id: c.client_id, secret: c.client_secret };
}

export async function saveToken(token) {
  await mkdir(SECRET_DIR, { recursive: true });
  await writeFile(OAUTH_TOKEN, JSON.stringify(token, null, 2), { mode: 0o600 });
}

async function tokenRequest(params) {
  const res = await fetch(TOKEN_URL, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params) });
  const j = await res.json();
  if (!res.ok) {
    const e = new Error(`${j.error || res.status}: ${j.error_description || ''}`);
    e.code = j.error;
    throw e;
  }
  return j;
}
export { tokenRequest };

async function fromOAuth() {
  const client = await oauthClient();
  const tok = await readJson(OAUTH_TOKEN);
  try {
    const j = await tokenRequest({ grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: client.id, client_secret: client.secret });
    return { token: j.access_token, who: tok.account || 'ログイン中のアカウント', kind: 'oauth', scope: j.scope || tok.scope || '' };
  } catch (e) {
    if (e.code === 'invalid_grant') throw new Error('ログインの有効期限が切れたか、許可が取り消されました。`node tools/analytics/google-login.mjs` でログインし直してください。');
    throw new Error(`アクセストークンを取得できません（${e.message}）`);
  }
}

async function fromServiceAccount() {
  const key = await readJson(SERVICE_ACCOUNT);
  const b64url = (b) => Buffer.from(b).toString('base64url');
  const now = Math.floor(Date.now() / 1000);
  const head = b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claim = b64url(JSON.stringify({ iss: key.client_email, scope: SCOPES.join(' '), aud: TOKEN_URL, iat: now, exp: now + 3600 }));
  const sig = createSign('RSA-SHA256').update(`${head}.${claim}`).sign(key.private_key, 'base64url');
  try {
    const j = await tokenRequest({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` });
    return { token: j.access_token, who: key.client_email, kind: 'service_account' };
  } catch (e) { throw new Error(`アクセストークンを取得できません（${e.message}）`); }
}

/** ログイン済みなら OAuth、無ければサービスアカウントの鍵を使う。 */
export async function accessToken() {
  if (await exists(OAUTH_TOKEN)) return fromOAuth();
  if (await exists(SERVICE_ACCOUNT)) return fromServiceAccount();
  throw new Error(`Google の認証情報がありません。${OAUTH_CLIENT} を置いてから \`node tools/analytics/google-login.mjs\` でログインしてください（tools/analytics/README.md）。`);
}
