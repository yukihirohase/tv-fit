// 絞り込み表示の型番ページ（src/lib/compact-model.ts）に、表示していない商品へのリンク（#stand-〈ID〉。商品ページや取付メモから）で
// 来たときは、全件表示へ移ってその商品を見せる。
const param = document.querySelector<HTMLElement>('[data-compact]')?.dataset.compact;

function openAllIfMissing() {
  if (!param || !location.hash.startsWith('#stand-')) return;
  if (document.getElementById(decodeURIComponent(location.hash.slice(1)))) return;
  location.replace(`${location.pathname}?${param}=1${location.hash}`);
}

openAllIfMissing();
window.addEventListener('hashchange', openAllIfMissing);
