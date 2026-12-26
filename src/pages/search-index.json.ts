import type { APIRoute } from 'astro';
import { getPublishedCatalog } from '../lib/cms-catalog';
import { buildSearchIndex } from '../lib/model-search';

export const prerender = false;

/** ヘッダーの型番検索が、検索を開いたときに一度だけ読む索引（公開済みの型番だけ）。 */
export const GET: APIRoute = async () => {
  const { televisions } = await getPublishedCatalog({ compatibility: 'none' });
  return Response.json(buildSearchIndex(televisions), { headers: { 'Cache-Control': 'public, max-age=600', 'X-Robots-Tag': 'noindex' } });
};
