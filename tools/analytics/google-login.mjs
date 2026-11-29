#!/usr/bin/env node
// 自分の Google アカウントでログインし、読み取り専用の更新トークンを %USERPROFILE%\.tv-fit\google-oauth-token.json に保存する。
// 最初に一度だけ実行する（許可を取り消したときや期限切れのときも再実行）。
//
//   node tools/analytics/google-login.mjs
//
// ブラウザで Google のログイン画面が開くので、Search Console・GA4 を見られるアカウントで「許可」を押す。
// トークンは PC にだけ保存する。Git やチャットに書かない。
import http from 'node:http';
import { randomBytes, createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { oauthClient, saveToken, tokenRequest, SCOPES, OAUTH_TOKEN } from './google-auth.mjs';

process.on('uncaughtException', (e) => { console.error(e.message || e); process.exit(1); });

const client = await oauthClient();
const verifier = randomBytes(32).toString('base64url');
const challenge = createHash('sha256').update(verifier).digest('base64url');
const state = randomBytes(16).toString('hex');

const server = http.createServer();
await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
const redirect = `http://127.0.0.1:${server.address().port}/`;

const url = 'https://accounts.google.com/o/oauth2/v2/auth?' + new URLSearchParams({
  client_id: client.id,
  redirect_uri: redirect,
  response_type: 'code',
  scope: [...SCOPES, 'openid', 'email'].join(' '),
  access_type: 'offline',
  prompt: 'consent',
  code_challenge: challenge,
  code_challenge_method: 'S256',
  state,
});

const code = await new Promise((resolve, reject) => {
  const timer = setTimeout(() => reject(new Error('5分以内にログインが終わりませんでした。もう一度実行してください。')), 5 * 60e3);
  server.on('request', (req, res) => {
    const q = new URL(req.url, redirect).searchParams;
    if (!q.has('code') && !q.has('error')) { res.writeHead(404); res.end(); return; }
    const ok = q.get('state') === state && q.has('code');
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(ok ? '<p>ログインできました。このタブを閉じてください。</p>' : `<p>ログインできませんでした（${String(q.get('error') || 'state が一致しません').replace(/[<>&]/g, '')}）。</p>`);
    clearTimeout(timer);
    if (ok) resolve(q.get('code')); else reject(new Error(`ログインできませんでした（${q.get('error') || 'state が一致しません'}）`));
  });
  console.log('ブラウザで Google のログイン画面を開きます。開かない場合は次の URL を開いてください:\n' + url + '\n');
  const [cmd, args] = process.platform === 'win32' ? ['rundll32', ['url.dll,FileProtocolHandler', url]]
    : process.platform === 'darwin' ? ['open', [url]] : ['xdg-open', [url]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).on('error', () => {}).unref();
}).finally(() => server.close());

const tok = await tokenRequest({ grant_type: 'authorization_code', code, code_verifier: verifier, redirect_uri: redirect, client_id: client.id, client_secret: client.secret });
if (!tok.refresh_token) throw new Error('更新トークンが返りませんでした。https://myaccount.google.com/permissions でこのアプリの許可を外してから、もう一度実行してください。');
let account = '';
try { account = JSON.parse(Buffer.from(tok.id_token.split('.')[1], 'base64url').toString()).email || ''; } catch { /* 表示用なので無くてよい */ }
const granted = String(tok.scope || '').split(' ');
const missing = SCOPES.filter((s) => !granted.includes(s));
await saveToken({ refresh_token: tok.refresh_token, scope: tok.scope, account, created_at: new Date().toISOString() });
console.log(`${account || 'Google アカウント'} でログインしました。トークンを ${OAUTH_TOKEN} に保存しました。`);
if (missing.length) console.log(`次の権限が許可されていません（チェックを外した場合）: ${missing.join(', ')}`);
