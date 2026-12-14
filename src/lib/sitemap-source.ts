import { getPublishedCatalog } from './cms-catalog';
import { getCompatibilitySummary, summaryFromCatalog, type CompatibilitySummary } from './compatibility-summary';
import { getStandSummary, standSummaryFromCatalog, type StandSummary } from './stand-compatibility';
import type { Stand, Television } from './data';

export interface SitemapSource { televisions: Television[]; stands: Stand[]; summary: CompatibilitySummary; standSummary: StandSummary }

/**
 * サイトマップ・llms.txt 用のデータ。テレビ（約560件）・商品は EmDash から読み、
 * 適合情報は D1 の集計（テレビごと・商品ごと）で済ませる。集計が使えないときだけ従来どおり全件を読む。
 */
export async function getSitemapSource(): Promise<SitemapSource> {
  const summary = await getCompatibilitySummary();
  if (summary) {
    const [{ televisions, stands }, standSummary] = await Promise.all([getPublishedCatalog({ compatibility: 'none' }), getStandSummary()]);
    return { televisions, stands, summary, standSummary };
  }
  const catalog = await getPublishedCatalog();
  return { televisions: catalog.televisions, stands: catalog.stands, summary: summaryFromCatalog(catalog), standSummary: standSummaryFromCatalog(catalog) };
}
