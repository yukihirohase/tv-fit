// 型番ページの商品一覧（スタンド／壁掛け金具）の並び替え・絞り込みと、選んだ商品の比較表。
// 並び替え・絞り込みの値はサーバーが商品カードに書いた data-list-* 属性（src/lib/product-list.ts）。
// JS が無いときは、ツールも「比較する」のチェックも出さず、サーバーで並べた一覧（在庫・売れ筋順）のまま。
import { compareListItems, isListSortOrder, matchesListFilter, readFacets, type ListFacets, type ListFilter, type ListSortOrder } from '../lib/product-list';

const yen = (value: number) => `¥${value.toLocaleString('ja-JP')}`;
const mm = (value: number) => `${value.toLocaleString('ja-JP')}mm`;

type Range = { key: 'price' | 'size'; low: HTMLInputElement; high: HTMLInputElement; min: number; max: number; output: HTMLOutputElement | null; format: (value: number) => string };

function setupList(section: HTMLElement) {
  const grid = section.querySelector<HTMLElement>('[data-product-list]');
  if (!grid) return;
  const cards = [...grid.querySelectorAll<HTMLElement>(':scope > .product-card')];
  if (cards.length === 0) return;
  const facets = new Map<HTMLElement, ListFacets>(cards.map(card => [card, readFacets(card.dataset)]));
  const tools = section.querySelector<HTMLElement>('[data-list-tools]');
  const empty = section.querySelector<HTMLElement>('[data-list-empty]');
  const status = section.querySelector<HTMLElement>('[data-list-status]');
  const sort = section.querySelector<HTMLSelectElement>('[data-list-sort]');
  const panel = section.querySelector<HTMLElement>('[data-list-filters]');
  const toggle = section.querySelector<HTMLButtonElement>('[data-list-filter-toggle]');
  const toggleCount = section.querySelector<HTMLElement>('[data-list-filter-count]');
  const checks = (group: string) => [...section.querySelectorAll<HTMLInputElement>(`[data-list-group="${group}"] input[type="checkbox"]`)];
  const checked = (group: string) => checks(group).filter(box => box.checked).map(box => box.value);
  const allChecks = [...checks('makers'), ...checks('types'), ...checks('features')];
  const ranges: Range[] = [...section.querySelectorAll<HTMLElement>('[data-list-range]')].flatMap(field => {
    const low = field.querySelector<HTMLInputElement>('[data-list-range-low]');
    const high = field.querySelector<HTMLInputElement>('[data-list-range-high]');
    if (!low || !high) return [];
    const key = field.dataset.listRange === 'price' ? 'price' : 'size';
    return [{ key, low, high, min: Number(field.dataset.min), max: Number(field.dataset.max), output: field.querySelector('output'), format: field.dataset.unit === 'yen' ? yen : mm } as Range];
  });

  const currentFilter = (): ListFilter => {
    const filter: ListFilter = { price: null, size: null, makers: checked('makers'), types: checked('types'), features: checked('features') };
    for (const range of ranges) {
      const low = Number(range.low.value);
      const high = Number(range.high.value);
      if (low > range.min || high < range.max) filter[range.key] = [low, high];
    }
    return filter;
  };

  const render = () => {
    const filter = currentFilter();
    const order: ListSortOrder = sort && isListSortOrder(sort.value) ? sort.value : 'popular';
    const sorted = [...cards].sort((a, b) => compareListItems(facets.get(a)!, facets.get(b)!, order));
    let shown = 0;
    for (const card of sorted) {
      const visible = matchesListFilter(facets.get(card)!, filter);
      card.hidden = !visible;
      if (visible) shown += 1;
      grid.append(card);
    }
    if (empty) empty.hidden = shown > 0;
    const active = filter.makers.length + filter.types.length + filter.features.length + (filter.price ? 1 : 0) + (filter.size ? 1 : 0);
    if (status) status.textContent = active ? `${cards.length}件中 ${shown}件を表示` : `${cards.length}件`;
    if (toggleCount) toggleCount.textContent = active ? `（${active}）` : '';
  };

  for (const range of ranges) {
    const update = (moved: HTMLInputElement) => {
      // 下限が上限を超えないようにする（動かした方を止める）。
      if (Number(range.low.value) > Number(range.high.value)) {
        if (moved === range.low) range.low.value = range.high.value;
        else range.high.value = range.low.value;
      }
      if (range.output) range.output.textContent = `${range.format(Number(range.low.value))} 〜 ${range.format(Number(range.high.value))}`;
      render();
    };
    range.low.addEventListener('input', () => update(range.low));
    range.high.addEventListener('input', () => update(range.high));
  }
  for (const box of allChecks) box.addEventListener('change', render);
  sort?.addEventListener('change', render);
  section.querySelector('[data-list-reset]')?.addEventListener('click', () => {
    for (const box of allChecks) box.checked = false;
    for (const range of ranges) {
      range.low.value = String(range.min);
      range.high.value = String(range.max);
      if (range.output) range.output.textContent = `${range.format(range.min)} 〜 ${range.format(range.max)}`;
    }
    render();
  });
  if (toggle && panel) {
    const setOpen = (open: boolean) => { panel.hidden = !open; toggle.setAttribute('aria-expanded', String(open)); };
    // 広い画面では最初から開き、狭い画面ではボタンで開く。
    setOpen(window.matchMedia('(min-width: 900px)').matches);
    toggle.addEventListener('click', () => setOpen(panel.hidden !== false));
  }
  if (tools) tools.hidden = false;
  render();

  setupCompare(section, grid, cards);
}

function setupCompare(section: HTMLElement, grid: HTMLElement, cards: HTMLElement[]) {
  const bar = section.querySelector<HTMLElement>('[data-compare-bar]');
  const dialog = section.querySelector<HTMLDialogElement>('[data-compare-dialog]');
  if (!bar || !dialog || typeof dialog.showModal !== 'function') return;
  const boxes = cards.flatMap(card => {
    const box = card.querySelector<HTMLInputElement>('[data-compare-check]');
    return box ? [box] : [];
  });
  if (boxes.length < 2) return;
  const count = bar.querySelector<HTMLElement>('[data-compare-count]');
  const hint = bar.querySelector<HTMLElement>('[data-compare-hint]');
  const open = bar.querySelector<HTMLButtonElement>('[data-compare-open]');
  const titleCount = dialog.querySelector<HTMLElement>('[data-compare-title-count]');
  const tableRows = [...dialog.querySelectorAll<HTMLTableRowElement>('tr')];

  const selected = () => boxes.filter(box => box.checked);
  const update = () => {
    const n = selected().length;
    bar.hidden = n === 0;
    if (count) count.textContent = String(n);
    if (hint) hint.hidden = n >= 2;
    if (open) open.disabled = n < 2;
    for (const box of boxes) box.closest('.product-card')?.classList.toggle('is-compared', box.checked);
  };
  for (const box of boxes) {
    box.closest<HTMLElement>('.compare-check')!.hidden = false;
    box.addEventListener('change', update);
  }
  bar.querySelector('[data-compare-clear]')?.addEventListener('click', () => {
    for (const box of boxes) box.checked = false;
    update();
  });
  open?.addEventListener('click', () => {
    const ids = new Set(selected().map(box => box.value));
    // 列（商品）は一覧の今の並び（並び替えの結果）に合わせ、選んだ商品だけを出す。
    const order = [...grid.querySelectorAll<HTMLElement>(':scope > .product-card')].map(card => card.id.replace(/^stand-/, ''));
    for (const row of tableRows) {
      const cells = new Map([...row.querySelectorAll<HTMLElement>('[data-compare-col]')].map(cell => [cell.dataset.compareCol!, cell]));
      for (const id of order) {
        const cell = cells.get(id);
        if (!cell) continue;
        cell.hidden = !ids.has(id);
        row.append(cell);
      }
    }
    if (titleCount) titleCount.textContent = String(ids.size);
    dialog.showModal();
  });
  // 商品名（カードへのリンク）を押したら比較表を閉じてカードへ移動する。移動は product-tabs.ts が行う。
  dialog.addEventListener('click', event => {
    if ((event.target as Element).closest('a[href^="#stand-"]') || event.target === dialog) dialog.close();
  });
  update();
}

for (const section of document.querySelectorAll<HTMLElement>('[data-tab-panel]')) setupList(section);
