#!/usr/bin/env node
/**
 * IndexNow で、新しく公開・更新したページを Bing などの検索エンジンに知らせる。
 * Bing の索引は ChatGPT 検索・Microsoft Copilot の回答元にもなるため、新機種のページが早く引用されやすくなる。
 *
 * - 本番の sitemap.xml を読み、前回送ったときから増えたURL・lastmod が変わったURLだけを送る。
 * - 前回の状態は --state のファイル（「URL<TAB>lastmod」の行）。無ければ全URLを送る（初回）。
 * - キーは公開前提の値（https://www.indexnow.org/documentation）。サイト直下の {キー}.txt で検証される。
 *
 * 使い方: node scripts/indexnow.mjs [--state indexnow-state.tsv] [--all] [--dry-run]
 */
import { readFile, writeFile } from 'node:fs/promises';

const KEY = '02d71d45248c6c5fe4920a99c9a70094';
const SITE = (process.env.INDEXNOW_SITE_URL ?? 'https://tv-fit.com').replace(/\/$/, '');
const ENDPOINT = 'https://api.indexnow.org/indexnow';
const MAX_URLS = 10000;

const args = process.argv.slice(2);
const flag = name => args.includes(name);
const option = name => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };

/** sitemap.xml の <url> を「URL → lastmod（無ければ空文字）」にする。 */
export function parseSitemap(xml) {
  const entries = new Map();
  for (const [, body] of xml.matchAll(/<url>([\s\S]*?)<\/url>/g)) {
    const loc = body.match(/<loc>([^<]+)<\/loc>/)?.[1]?.trim();
    if (!loc) continue;
    const lastmod = body.match(/<lastmod>([^<]+)<\/lastmod>/)?.[1]?.trim() ?? '';
    entries.set(loc.replace(/&amp;/g, '&'), lastmod);
  }
  return entries;
}

/** 前回から増えた・lastmod が変わったURL。 */
export function changedUrls(current, previous) {
  return [...current].filter(([url, lastmod]) => previous.get(url) !== lastmod).map(([url]) => url);
}

const parseState = text => new Map(text.split('\n').filter(Boolean).map(line => {
  const [url, lastmod = ''] = line.split('\t');
  return [url, lastmod];
}));

async function main() {
  const keyResponse = await fetch(`${SITE}/${KEY}.txt`);
  if (!keyResponse.ok || (await keyResponse.text()).trim() !== KEY) {
    throw new Error(`キーファイル ${SITE}/${KEY}.txt を確認できません（${keyResponse.status}）。デプロイ後に実行してください。`);
  }
  const sitemap = await fetch(`${SITE}/sitemap.xml`);
  if (!sitemap.ok) throw new Error(`sitemap.xml を取得できません（${sitemap.status}）`);
  const current = parseSitemap(await sitemap.text());
  if (current.size === 0) throw new Error('sitemap.xml にURLがありません');

  const statePath = option('--state');
  let previous = new Map();
  if (statePath && !flag('--all')) {
    try { previous = parseState(await readFile(statePath, 'utf8')); } catch { /* 初回は全件 */ }
  }
  const host = new URL(SITE).host;
  const urls = changedUrls(current, previous).filter(url => new URL(url).host === host);
  console.log(`sitemap: ${current.size}件 / 前回の記録: ${previous.size}件 / 送信: ${urls.length}件`);
  for (const url of urls.slice(0, 20)) console.log(`  ${url}`);
  if (urls.length > 20) console.log(`  ...ほか${urls.length - 20}件`);

  if (!flag('--dry-run')) {
    for (let i = 0; i < urls.length; i += MAX_URLS) {
      const urlList = urls.slice(i, i + MAX_URLS);
      const response = await fetch(ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json; charset=utf-8' },
        body: JSON.stringify({ host, key: KEY, keyLocation: `${SITE}/${KEY}.txt`, urlList }),
      });
      // 200: 受付済み、202: 受付済み（キーの検証待ち）。それ以外は失敗。
      if (response.status !== 200 && response.status !== 202) {
        throw new Error(`IndexNow が ${response.status} を返しました: ${(await response.text()).slice(0, 300)}`);
      }
      console.log(`IndexNow: ${urlList.length}件を送信（${response.status}）`);
    }
    if (statePath) await writeFile(statePath, [...current].map(([url, lastmod]) => `${url}\t${lastmod}`).join('\n') + '\n');
  }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch(error => { console.error(error.message); process.exit(1); });
}
