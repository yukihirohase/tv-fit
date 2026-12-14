// 「条件で選ぶ」一覧（src/components/StandFinder.astro）の絞り込み・並び替え。
// 値はサーバーが商品カードに書いた data-finder-* 属性（src/lib/stand-finder.ts）。条件は URL のクエリに残す。
import {
  activeFilterCount, compareFinderItems, filterFromParams, filterToParams, isFinderSortOrder, matchesFinder, readFinderFacets,
  type FinderFacets, type FinderFilter, type FinderSortOrder,
} from '../lib/stand-finder';
import type { StandCategoryId } from '../lib/categories';

function setupFinder(root: HTMLElement) {
  const list = root.querySelector<HTMLElement>('[data-finder-list]');
  const tools = root.querySelector<HTMLElement>('[data-finder-tools]');
  if (!list || !tools) return;
  const cards = [...list.querySelectorAll<HTMLElement>(':scope > .stand-list-card')];
  if (cards.length < 2) return;
  const facets = new Map<HTMLElement, FinderFacets>(cards.map(card => [card, readFinderFacets(card.dataset)]));
  const select = (name: string) => root.querySelector<HTMLSelectElement>(`[data-finder-${name}]`);
  const inch = select('inch');
  const kg = select('kg');
  const price = select('price');
  const vesa = select('vesa');
  const sort = select('sort');
  const places = [...root.querySelectorAll<HTMLInputElement>('[data-finder-place] input[type="radio"]')];
  const checks = (group: string) => [...root.querySelectorAll<HTMLInputElement>(`[data-finder-group="${group}"] input[type="checkbox"]`)];
  const more = root.querySelector<HTMLElement>('[data-finder-more]');
  const moreToggle = root.querySelector<HTMLButtonElement>('[data-finder-more-toggle]');
  const moreCount = root.querySelector<HTMLElement>('[data-finder-more-count]');
  const status = root.querySelector<HTMLElement>('[data-finder-status]');
  const empty = root.querySelector<HTMLElement>('[data-finder-empty]');
  const resets = [...root.querySelectorAll<HTMLButtonElement>('[data-finder-reset]')];
  const total = root.querySelector<HTMLElement>('[data-finder-total]');

  const numberOf = (element: HTMLSelectElement | null) => (element && element.value !== '' ? Number(element.value) : null);
  const checked = (group: string) => checks(group).filter(box => box.checked && !box.closest<HTMLElement>('[data-finder-for]')?.hidden).map(box => box.value);

  const current = (): { filter: FinderFilter; sort: FinderSortOrder } => ({
    filter: {
      category: (places.find(radio => radio.checked)?.value || null) as StandCategoryId | null,
      styles: checked('type'),
      inches: numberOf(inch),
      weight: numberOf(kg),
      features: checked('feature'),
      priceMax: numberOf(price),
      makers: checked('maker'),
      vesa: vesa?.value || null,
    },
    sort: sort && isFinderSortOrder(sort.value) ? sort.value : 'popular',
  });

  /** 置き方に合わないタイプ・機能の選択肢は隠す（隠したものは条件に数えない）。 */
  const syncPlace = (category: string | null) => {
    for (const element of root.querySelectorAll<HTMLElement>('[data-finder-for]')) {
      element.hidden = !!category && !element.dataset.finderFor!.split(' ').includes(category);
    }
  };

  const setSelect = (element: HTMLSelectElement | null, value: number | string | null) => {
    if (!element) return;
    const text = value === null ? '' : String(value);
    element.value = [...element.options].some(option => option.value === text) ? text : '';
  };

  const apply = (filter: FinderFilter, order: FinderSortOrder) => {
    for (const radio of places) radio.checked = radio.value === (filter.category ?? '');
    syncPlace(filter.category);
    for (const [group, values] of [['type', filter.styles], ['feature', filter.features], ['maker', filter.makers]] as const) {
      for (const box of checks(group)) box.checked = values.includes(box.value);
    }
    setSelect(inch, filter.inches);
    setSelect(kg, filter.weight);
    setSelect(price, filter.priceMax);
    setSelect(vesa, filter.vesa);
    setSelect(sort, order);
  };

  const render = (updateUrl = true) => {
    const { filter, sort: order } = current();
    const sorted = [...cards].sort((a, b) => compareFinderItems(facets.get(a)!, facets.get(b)!, order));
    let shown = 0;
    for (const card of sorted) {
      const visible = matchesFinder(facets.get(card)!, filter);
      card.hidden = !visible;
      if (visible) shown += 1;
      list.append(card);
    }
    const active = activeFilterCount(filter);
    const narrowed = active > 0 || filter.category !== null;
    if (empty) empty.hidden = shown > 0;
    if (status) status.textContent = narrowed ? `${cards.length}件中 ${shown}件` : `${cards.length}件`;
    if (total) total.textContent = `（${narrowed ? `${shown}/${cards.length}` : cards.length}件）`;
    const hiddenActive = filter.styles.length + filter.features.length + filter.makers.length + (filter.vesa ? 1 : 0);
    if (moreCount) moreCount.textContent = hiddenActive ? `（${hiddenActive}）` : '';
    for (const reset of resets) if (reset.closest('[data-finder-tools]')) reset.hidden = !narrowed && order === 'popular';
    if (updateUrl) {
      const params = filterToParams(filter, order).toString();
      const url = `${location.pathname}${params ? `?${params}` : ''}${location.hash}`;
      if (url !== `${location.pathname}${location.search}${location.hash}`) history.replaceState(history.state, '', url);
    }
  };

  for (const radio of places) radio.addEventListener('change', () => { syncPlace(radio.value || null); render(); });
  for (const element of [inch, kg, price, vesa, sort]) element?.addEventListener('change', () => render());
  for (const box of [...checks('type'), ...checks('feature'), ...checks('maker')]) box.addEventListener('change', () => render());
  for (const reset of resets) {
    reset.addEventListener('click', () => {
      apply({ category: null, styles: [], inches: null, weight: null, features: [], priceMax: null, makers: [], vesa: null }, 'popular');
      render();
    });
  }
  if (moreToggle && more) {
    const setOpen = (open: boolean) => { more.hidden = !open; moreToggle.setAttribute('aria-expanded', String(open)); };
    moreToggle.addEventListener('click', () => setOpen(more.hidden !== false));
    const initial = filterFromParams(new URLSearchParams(location.search)).filter;
    // 一覧がすぐ見えるよう閉じておく。URL で細かい条件が選ばれているときだけ最初から開く。
    setOpen(initial.styles.length + initial.features.length + initial.makers.length > 0 || initial.vesa !== null);
  }

  const initial = filterFromParams(new URLSearchParams(location.search));
  apply(initial.filter, initial.sort);
  tools.hidden = false;
  render(false);
}

for (const root of document.querySelectorAll<HTMLElement>('[data-stand-finder]')) setupFinder(root);
