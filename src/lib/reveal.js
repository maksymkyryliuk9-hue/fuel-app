// Adds class "in" the first time an element becomes visible (hidden screens don't count),
// so bars and charts grow once instead of on every render. Once that first reveal has had
// time to play, it also adds "settled": CSS uses it to make later data changes quick
// updates rather than a replay of the slow reveal.
const SETTLE_MS = 1100;

export function reveal(node) {
  let timer;
  const show = () => {
    node.classList.add('in');
    timer = setTimeout(() => node.classList.add('settled'), SETTLE_MS);
  };
  if (typeof IntersectionObserver === 'undefined') {
    show();
    return {};
  }
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      requestAnimationFrame(show);
      io.disconnect();
    }
  });
  io.observe(node);
  return {
    destroy: () => {
      io.disconnect();
      clearTimeout(timer);
    }
  };
}
