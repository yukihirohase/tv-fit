/** 商品一覧（/stands/・用途別）で最初に見せる件数と、「もっと見る」で増やす件数。 */
export const STAND_PAGE_SIZE = 12;
export const nextPageSize = (limit: number): number => limit + STAND_PAGE_SIZE * 2;
