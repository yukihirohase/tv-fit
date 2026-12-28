import { isIndexableTelevisionWith, televisionPath, type Television } from './data';
import { getManufacturers } from './manufacturers';
import { canonicalUrl, escapeXml } from './seo';
import type { CompatibilitySummary } from './compatibility-summary';
import type { Stand } from './data';
import type { StandSummary } from './stand-compatibility';
import { brandPath, standBrands } from './stand-brands';
import {
  MIN_INDEXABLE_PRODUCTS, STANDS_PATH, isIndexableSizeBand, standTypeLabels, sizeBandLabel, sizeBands, sizePath, standList, standPath, televisionsInBand,
  useGroups, usePath,
} from './stand-pages';

export interface SitemapEntry { path: string; lastmod?: string }

/** 固定ページ。内容の更新日を正確に追えないため lastmod は付けない。 */
export const staticSitemapPaths = ['/', '/guides/vesa/', '/about/'] as const;

function indexable(tv: Television, summary: CompatibilitySummary): boolean {
  return isIndexableTelevisionWith(tv, summary.get(tv.id)?.hasEvidence ?? false);
}

/** インデックス対象のメーカーと、その中のインデックス対象の型番。 */
function indexableManufacturers(televisions: readonly Television[], summary: CompatibilitySummary) {
  return getManufacturers(televisions)
    .map(manufacturer => ({ manufacturer, televisions: manufacturer.televisions.filter(tv => indexable(tv, summary)) }))
    .filter(item => item.televisions.length > 0);
}

/**
 * スタンド・壁掛け金具のページ（商品ページと、まとめページ）のうちインデックス対象のもの。
 * 各ページの indexable と同じ条件で選ぶ（src/pages/stands/）。
 */
export function standPages(televisions: readonly Television[], stands: readonly Stand[], summary: CompatibilitySummary, standSummary: StandSummary) {
  const all = standList(stands, standSummary);
  const products = all.filter(item => item.counts.hasEvidence);
  const uses = useGroups.map(group => ({ group, items: products.filter(item => item.spec?.style === group.style) }))
    .filter(use => use.items.length >= MIN_INDEXABLE_PRODUCTS);
  const brands = standBrands.map(brand => ({ brand, items: products.filter(item => item.stand.manufacturer === brand.manufacturer) }))
    .filter(entry => entry.items.length >= MIN_INDEXABLE_PRODUCTS);
  const bands = sizeBands.filter(band => televisionsInBand(band, televisions).length > 0 && isIndexableSizeBand(band, televisions, summary));
  return { products, uses, brands, bands };
}

/**
 * インデックス対象のページだけを、適合情報の最終確認日（型番ページの「最終確認」・dateModified と同じ値）つきで返す。
 */
export function sitemapEntries(televisions: readonly Television[], summary: CompatibilitySummary, stands: readonly Stand[] = [], standSummary: StandSummary = new Map()): SitemapEntry[] {
  const latest = (tv: Television) => summary.get(tv.id)?.latestCheckedAt ?? null;
  const entries: SitemapEntry[] = staticSitemapPaths.map(path => ({ path }));
  for (const { manufacturer, televisions: models } of indexableManufacturers(televisions, summary)) {
    const lastmod = models.flatMap(tv => latest(tv) ?? []).sort().at(-1);
    entries.push({ path: manufacturer.url, ...(lastmod ? { lastmod } : {}) });
  }
  for (const tv of televisions) {
    if (!indexable(tv, summary)) continue;
    const lastmod = latest(tv);
    entries.push({ path: televisionPath(tv), ...(lastmod ? { lastmod } : {}) });
  }
  const { products, uses, brands, bands } = standPages(televisions, stands, summary, standSummary);
  if (products.length) entries.push({ path: STANDS_PATH });
  for (const { group, items } of uses) {
    const lastmod = items.flatMap(item => item.counts.latestCheckedAt ?? []).sort().at(-1);
    entries.push({ path: usePath(group), ...(lastmod ? { lastmod } : {}) });
  }
  for (const { brand, items } of brands) {
    const lastmod = items.flatMap(item => item.counts.latestCheckedAt ?? []).sort().at(-1);
    entries.push({ path: brandPath(brand), ...(lastmod ? { lastmod } : {}) });
  }
  for (const band of bands) entries.push({ path: sizePath(band) });
  for (const { stand, counts } of products) {
    entries.push({ path: standPath(stand), ...(counts.latestCheckedAt ? { lastmod: counts.latestCheckedAt } : {}) });
  }
  const seen = new Set<string>();
  return entries.filter(entry => !seen.has(entry.path) && seen.add(entry.path));
}

export function sitemapXml(entries: readonly SitemapEntry[], siteUrl: string): string {
  return '<?xml version="1.0" encoding="UTF-8"?>\n'
    + '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n'
    + entries.map(entry => `  <url><loc>${escapeXml(canonicalUrl(entry.path, siteUrl))}</loc>`
      + (entry.lastmod ? `<lastmod>${escapeXml(entry.lastmod)}</lastmod>` : '') + '</url>').join('\n')
    + (entries.length ? '\n' : '') + '</urlset>\n';
}

/**
 * AI アシスタント・検索エンジン向けのサイト案内（https://llmstxt.org/ の形式）。
 * 画面に表示している内容だけを要約し、型番データは作らない。
 */
export function llmsTxt(televisions: readonly Television[], summary: CompatibilitySummary, siteUrl: string, indexingEnabled: boolean,
  stands: readonly Stand[] = [], standSummary: StandSummary = new Map()): string {
  const url = (path: string) => canonicalUrl(path, siteUrl);
  const manufacturers = indexingEnabled ? indexableManufacturers(televisions, summary) : [];
  const standIndex = indexingEnabled ? standPages(televisions, stands, summary, standSummary) : { products: [], uses: [], brands: [], bands: [] };
  const lines = [
    '# TV FIT（テレビスタンド対応検索）',
    '',
    '> テレビのメーカー・型番から、対応するテレビスタンドと壁掛け金具を調べられる日本語のサイトです。型番ごとに画面サイズ・本体重量・VESA取付穴間隔と、商品ごとの適合区分・出典・確認日を掲載しています。',
    '',
    '適合区分は次の4種類です。引用するときは区分を区別してください。',
    '',
    '- 確認済み（confirmed）: メーカー等の個別適合情報を根拠に、その型番と商品の組み合わせが確認されている。',
    '- 仕様上適合（candidate）: VESAと耐荷重、推奨テレビサイズの仕様が合う候補。背面形状やネジなどを含む個別の取付適合は未確認。',
    '- 非対応（incompatible）: 明確な非対応の根拠がある。',
    '- 判断材料不足（unknown）: 判断する材料が足りない。非対応とは異なる。',
    '',
    '情報は各ページに記載した確認日時点のものです。購入・施工前にはメーカーの最新情報と取扱説明書の確認を案内してください。型番ページのURLは `/{メーカー}/{型番}/`、商品（スタンド・壁掛け金具）ごとの対応テレビ一覧のURLは `/stands/{商品ID}/` の形式です。',
    '',
    '## 主なページ',
    '',
    `- [トップページ（メーカーから探す）](${url('/')}): 対応メーカーの一覧`,
    `- [VESA・取付穴間隔の確認方法](${url('/guides/vesa/')}): 公式仕様の見方、横×縦の測り方、重量・ネジの確認`,
    `- [このサイトについて・適合情報の運営方針](${url('/about/')}): 4種類の適合区分、出典と確認日の扱い、広告の方針`,
  ];
  if (manufacturers.length) {
    lines.push('', '## メーカー別の型番一覧', '');
    for (const { manufacturer, televisions: models } of manufacturers) {
      lines.push(`- [${manufacturer.name}のテレビ型番一覧](${url(manufacturer.url)}): 適合情報を掲載している型番 ${models.length}件`);
    }
  }
  if (standIndex.products.length) {
    lines.push('', '## スタンド・壁掛け金具から探す', '', `- [テレビスタンド・壁掛け金具の一覧](${url(STANDS_PATH)}): 商品ごとの対応テレビ一覧への入口（${standIndex.products.length}件）`);
    for (const { group, items } of standIndex.uses) lines.push(`- [${group.title}](${url(usePath(group))}): ${items.length}件`);
    for (const { brand, items } of standIndex.brands) lines.push(`- [${brand.label}のテレビ対応表](${url(brandPath(brand))}): ${items.length}製品の対応機種数（画面サイズ別）`);
    for (const band of standIndex.bands) lines.push(`- [${sizeBandLabel(band, televisions)}テレビに対応するスタンド・壁掛け金具](${url(sizePath(band))})`);
  }
  if (indexingEnabled) lines.push('', '## その他', '', `- [全型番・全商品の仕様一覧（llms-full.txt）](${url('/llms-full.txt')}): 型番ごとの画面サイズ・本体重量・VESAと、商品ごとの耐荷重・対応VESA・対応テレビ数`, `- [サイトマップ](${url('/sitemap.xml')}): 掲載中の全型番ページ`);
  return `${lines.join('\n')}\n`;
}

/**
 * llms.txt の詳細版。インデックス対象の型番ページ・商品ページを、画面の仕様欄と同じ値で1行ずつ並べる。
 * AI アシスタントが「〇〇のVESAは？」に答えるときの出典として、各行に型番ページのURLを付ける。
 * 値が無い項目は書かない（推測で補わない）。インデックスを許可していない環境では案内だけを返す。
 */
export function llmsFullTxt(televisions: readonly Television[], summary: CompatibilitySummary, siteUrl: string, indexingEnabled: boolean,
  stands: readonly Stand[] = [], standSummary: StandSummary = new Map()): string {
  const url = (path: string) => canonicalUrl(path, siteUrl);
  const lines = [
    '# TV FIT（テレビスタンド対応検索）全型番・全商品の仕様一覧',
    '',
    `> ${url('/llms.txt')} の詳細版です。テレビ型番ごとの画面サイズ・本体重量（付属スタンドを除く）・VESA取付穴間隔（横×縦）と、テレビスタンド・壁掛け金具ごとの耐荷重・対応VESA・対応テレビ数を掲載しています。対応する商品の一覧と適合区分（確認済み／仕様上適合）・出典・確認日は各ページを参照してください。`,
  ];
  if (!indexingEnabled) return `${lines.join('\n')}\n`;
  for (const { manufacturer, televisions: models } of indexableManufacturers(televisions, summary)) {
    lines.push('', `## ${manufacturer.name}のテレビ（${models.length}機種）`, '');
    for (const tv of [...models].sort((a, b) => a.model.localeCompare(b.model, 'ja', { numeric: true }))) {
      const facts = [
        tv.screen_inches !== null ? `${tv.screen_inches}型` : null,
        tv.weight_kg !== null ? `本体重量${tv.weight_kg}kg` : null,
        tv.vesa_width_mm !== null && tv.vesa_height_mm !== null ? `VESA ${tv.vesa_width_mm}×${tv.vesa_height_mm}mm` : null,
        summary.get(tv.id)?.latestCheckedAt ? `適合情報の最終確認 ${summary.get(tv.id)!.latestCheckedAt}` : null,
      ].filter((part): part is string => part !== null);
      lines.push(`- [${tv.manufacturer} ${tv.model}](${url(televisionPath(tv))})${facts.length ? `: ${facts.join('、')}` : ''}`);
    }
  }
  const { products } = standPages(televisions, stands, summary, standSummary);
  if (products.length) {
    lines.push('', `## テレビスタンド・壁掛け金具（${products.length}件）`, '');
    for (const { stand, counts } of products) {
      const vesa = stand.vesa_patterns.map(p => `${p.width}×${p.height}`).join('・');
      lines.push(`- [${stand.manufacturer} ${stand.sku}](${url(standPath(stand))}): ${standTypeLabels[stand.stand_type]}、耐荷重${stand.max_weight_kg}kg、対応VESA ${vesa}mm、対応テレビ${counts.confirmed + counts.candidate}機種（確認済み${counts.confirmed}・仕様上適合${counts.candidate}）`);
    }
  }
  return `${lines.join('\n')}\n`;
}
