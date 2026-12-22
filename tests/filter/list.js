// a virtualised list like x's: rows are placed absolutely and measured, only those near the screen are in the dom, and
// more rows are loaded while less than 1.75 screens are left below.
window.__loads = 0;
window.makeList = ({ box, create, more, keepsEmpty }) => {
  const items = [];
  const sizes = new Map();
  const nodes = new Map();
  let loading = false;
  let dead = false;
  const observer = new ResizeObserver((entries) => {
    let changed = false;
    for (const { target } of entries) {
      const size = target.offsetHeight;
      // x-web: a row without height counts as not measured yet and keeps its old size
      if (!nodes.has(target.__key) || (!size && !keepsEmpty) || sizes.get(target.__key) === size) continue;
      sizes.set(target.__key, size);
      changed = true;
    }
    if (changed) draw();
  });
  function draw() {
    if (dead) return;
    const from = scrollY - 800;
    const to = scrollY + innerHeight + 800;
    const keep = new Set();
    let y = 0;
    items.forEach((item, i) => {
      const size = sizes.get(item.key) ?? 200;
      if (y + size >= from && y <= to) {
        keep.add(item.key);
        let node = nodes.get(item.key);
        if (!node) {
          node = create(item, i);
          node.__key = item.key;
          nodes.set(item.key, node);
          box.append(node);
          observer.observe(node);
        }
        node.style.transform = `translateY(${y}px)`;
        if (node.dataset.index) node.dataset.index = i;
      }
      y += size;
    });
    for (const [key, node] of nodes) if (!keep.has(key)) (observer.unobserve(node), node.remove(), nodes.delete(key));
    box.style.height = `${y}px`;
    if (loading || y - scrollY - innerHeight > innerHeight * 1.75) return;
    loading = true;
    setTimeout(async () => {
      const next = await more();
      if (!next?.length) return;
      window.__loads++;
      items.push(...next);
      loading = false;
      draw();
    }, 30);
  }
  addEventListener('scroll', draw);
  return { add: (list) => (items.push(...list), draw()), end: () => { dead = true; box.replaceChildren(); } };
};
// j / k like x-web's: the next stop in the list gets the focus, without looking whether it is visible
addEventListener('keydown', (e) => {
  const step = { j: 1, k: -1 }[e.key];
  if (!step || e.target.closest?.('input')) return;
  const stops = [...document.querySelectorAll('[data-navigation-stop]')].sort((a, b) => a.closest('li').dataset.index - b.closest('li').dataset.index);
  stops[stops.indexOf(document.activeElement) + step]?.focus();
});
