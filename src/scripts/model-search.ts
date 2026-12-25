import type { ModelSearchResult, SearchIndex } from '../lib/model-search';
import { MAX_RESULTS } from '../lib/search-limits';
import { trackEvent } from '../lib/analytics';

const dialog = document.querySelector<HTMLDialogElement>('[data-model-search]');
const form = dialog?.querySelector<HTMLFormElement>('[data-model-search-form]');
const input = dialog?.querySelector<HTMLInputElement>('[data-model-search-input]');
const status = dialog?.querySelector<HTMLElement>('[data-model-search-status]');
const list = dialog?.querySelector<HTMLUListElement>('[data-model-search-results]');

if (dialog && form && input && status && list && typeof dialog.showModal === 'function') {
  const hint = status.textContent ?? '';
  type Search = (query: string) => ModelSearchResult;
  let loading: Promise<Search> | null = null;
  // 索引と検索処理は、検索を開いたときに初めて読む（ページの表示を遅くしない）。
  const load = () => loading ??= Promise.all([
    import('../lib/model-search'),
    fetch('/search-index.json').then(response => {
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      return response.json() as Promise<SearchIndex>;
    }),
  ]).then(([{ createModelSearch }, index]) => { ready = true; return createModelSearch(index); }).catch(error => { loading = null; throw error; });

  let ready = false;
  let composing = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let measured = '';

  function row(href: string, title: string, meta: string, badge: string | null, onClick?: () => void): HTMLLIElement {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.className = 'model-search-result';
    link.href = href;
    const text = document.createElement('span');
    const name = document.createElement('strong');
    name.textContent = title;
    const small = document.createElement('small');
    small.textContent = meta;
    text.append(name, small);
    link.append(text);
    if (badge) {
      const mark = document.createElement('span');
      mark.className = 'model-search-badge';
      mark.textContent = badge;
      link.append(mark);
    }
    if (onClick) link.addEventListener('click', onClick);
    item.append(link);
    return item;
  }

  /** 入力中の文字で結果を出す。戻り値は、その入力に対する結果（入力が変わっていれば null）。 */
  async function render(): Promise<ModelSearchResult | null> {
    const query = input!.value;
    if (!query.trim()) {
      list!.replaceChildren();
      list!.hidden = true;
      status!.textContent = hint;
      return null;
    }
    if (!ready) status!.textContent = '検索しています…';
    let search: Search;
    try { search = await load(); } catch {
      status!.textContent = '検索データを読み込めませんでした。メーカーの一覧から選んでください。';
      return null;
    }
    if (input!.value !== query) return null;
    const found = search(query);
    const { maker, results } = found;
    const track = (match: string, id: string, manufacturer: string) => () => trackEvent('tv_result_click', { tv_id: id, manufacturer, match });
    list!.replaceChildren(
      ...results.map(({ item, match }) => row(item.url, item.model, `${item.manufacturer}${item.screen_inches === null ? '' : `・${item.screen_inches}型`}`, match === 'similar' ? '似た型番' : null, track(match, item.id, item.manufacturer))),
      ...(maker ? [row(maker.url, `${maker.name} の型番一覧`, `${maker.count}機種`, null)] : []),
    );
    list!.hidden = list!.childElementCount === 0;
    const direct = results.some(result => result.match !== 'similar');
    status!.textContent = direct ? `${results.length >= MAX_RESULTS ? `候補が多いため${MAX_RESULTS}件まで表示しています。続きを入力するか、` : `${results.length}件の候補があります。`}お使いのテレビと同じ型番を選んでください。`
      : results.length ? '一致する型番はありません。似た型番は別の製品なので、末尾の記号まで確かめてください。'
      : maker ? 'メーカーの型番一覧から選べます。'
      : '見つかりませんでした。型番の一部だけで試すか、メーカーの一覧から選んでください。';
    return found;
  }
  function measure(found: ModelSearchResult | null) {
    const query = input!.value.trim();
    if (!found || query.length < 2 || query === measured) return;
    measured = query;
    trackEvent('tv_search', { query_length: Math.min(query.length, 100), manufacturer: found.maker?.name ?? 'all', result_count: found.results.length });
  }

  const schedule = () => {
    clearTimeout(timer);
    if (composing) return;
    void render();
    // 計測は、入力が落ち着いてから1回だけ。
    timer = setTimeout(() => { void render().then(measure); }, 1000);
  };
  input.addEventListener('input', schedule);
  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; schedule(); });
  form.addEventListener('submit', event => {
    event.preventDefault();
    clearTimeout(timer);
    if (composing) return;
    void render().then(found => {
      measure(found);
      // 正式な型番が1つに決まるときだけそのまま移動し、それ以外は一覧から選んでもらう。
      const exact = found?.results.filter(result => result.match === 'exact') ?? [];
      const links = list!.querySelectorAll<HTMLAnchorElement>('a');
      if (exact.length === 1) links[found!.results.indexOf(exact[0]!)]?.click();
      else links[0]?.focus();
    });
  });

  for (const opener of document.querySelectorAll<HTMLElement>('[data-model-search-open]')) {
    opener.addEventListener('click', event => {
      if (event instanceof MouseEvent && (event.metaKey || event.ctrlKey || event.shiftKey)) return;
      event.preventDefault();
      dialog.showModal();
      input.focus();
      input.select();
      void load().catch(() => undefined);
    });
  }
  dialog.addEventListener('click', event => {
    const target = event.target;
    if (target === dialog || (target instanceof Element && target.closest('[data-model-search-close]'))) dialog.close();
  });
}
