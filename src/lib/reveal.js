// Adds class "in" the first time an element becomes visible (hidden screens don't count),
// so bars and charts grow once instead of on every render.
export function reveal(node) {
  if (typeof IntersectionObserver === 'undefined') {
    node.classList.add('in');
    return {};
  }
  const io = new IntersectionObserver((entries) => {
    if (entries.some((e) => e.isIntersecting)) {
      requestAnimationFrame(() => node.classList.add('in'));
      io.disconnect();
    }
  });
  io.observe(node);
  return { destroy: () => io.disconnect() };
}
