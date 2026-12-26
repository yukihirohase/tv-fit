// 商品ページ（/stands/{id}/）の「対応するテレビ」を、入力した型番で絞り込む。
import { normalizeModel } from '../lib/normalize';

const root = document.querySelector<HTMLElement>('[data-fit-search]');
const input = root?.querySelector<HTMLInputElement>('[data-fit-search-input]');
const status = root?.querySelector<HTMLElement>('[data-fit-search-status]');
const toc = document.querySelector<HTMLElement>('.stand-fit-toc');

if (root && input && status) {
  const groups = [...document.querySelectorAll<HTMLElement>('[data-fit-group]')].map(element => ({
    element,
    rows: [...element.querySelectorAll<HTMLElement>('[data-fit-model]')].map(row => ({ row, model: normalizeModel(row.dataset.fitModel ?? '') })),
  }));
  const render = () => {
    const query = normalizeModel(input.value);
    let found = 0;
    for (const { element, rows } of groups) {
      let visible = 0;
      for (const { row, model } of rows) {
        row.hidden = !model.includes(query);
        if (!row.hidden) visible += 1;
      }
      element.hidden = visible === 0;
      found += visible;
    }
    if (toc) toc.hidden = query !== '';
    // 一覧に無い型番は「非対応」とは言い切れない（未登録・確認中のことがある）。
    status.textContent = !query ? ''
      : found ? `${found}機種が見つかりました。末尾の記号まで同じ型番か確かめてください。`
      : 'この商品の対応テレビには見つかりませんでした。対応していないか、当サイトに未登録の型番です。';
  };
  input.addEventListener('input', render);
  root.hidden = false;
  // 「戻る」でブラウザが入力を復元したときにも合わせる。
  render();
  window.addEventListener('pageshow', render);
}
