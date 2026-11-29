// 横スクロールのカルーセル（[data-carousel]）に前後ボタン（ブロックの縦中央）と「n〜m / 全k件」を付ける。
// 端まで来たら、その向きのボタンは消す（disabled → CSS で非表示）。
// JS が無いときはスクロール（scroll-snap）だけで全ブロックを見られる。
document.querySelectorAll<HTMLElement>('[data-carousel]').forEach(root => {
  const track = root.querySelector<HTMLElement>('[data-carousel-track]');
  const prev = root.querySelector<HTMLButtonElement>('[data-carousel-prev]');
  const next = root.querySelector<HTMLButtonElement>('[data-carousel-next]');
  const status = root.querySelector<HTMLElement>('[data-carousel-status]');
  if (!track || !prev || !next || !status) return;
  const cards = [...track.children] as HTMLElement[];
  if (cards.length === 0) return;
  const step = () => (cards[1] ? cards[1].offsetLeft - cards[0]!.offsetLeft : cards[0]!.offsetWidth);
  const update = () => {
    const max = track.scrollWidth - track.clientWidth;
    const scrollable = max > 2;
    prev.hidden = next.hidden = status.hidden = !scrollable;
    prev.disabled = track.scrollLeft <= 2;
    next.disabled = track.scrollLeft >= max - 2;
    // 全体が見えているブロックだけを数える（3.5枚表示なら半分見えている4枚目は数えない）。
    const size = step();
    const gap = size - cards[0]!.offsetWidth;
    const first = Math.min(cards.length - 1, Math.ceil(track.scrollLeft / size - 0.05));
    const last = Math.max(first + 1, Math.min(cards.length, Math.floor((track.scrollLeft + track.clientWidth + gap + 1) / size)));
    status.textContent = `${first + 1}${last > first + 1 ? `〜${last}` : ''} / ${cards.length}件`;
  };
  // 連打してもずれないよう、スクロール中でも「次に止まる位置」から数えて移動する。
  let target = 0;
  const go = (direction: number) => {
    const max = track.scrollWidth - track.clientWidth;
    const from = Math.abs(track.scrollLeft - target) < step() ? target : track.scrollLeft;
    target = Math.max(0, Math.min(max, Math.round(from / step()) * step() + direction * step()));
    track.scrollTo({ left: target, behavior: 'smooth' });
  };
  prev.addEventListener('click', () => go(-1));
  next.addEventListener('click', () => go(1));
  track.addEventListener('keydown', event => {
    if (event.key === 'ArrowRight') { event.preventDefault(); go(1); }
    if (event.key === 'ArrowLeft') { event.preventDefault(); go(-1); }
  });
  track.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update);
  update();
});
