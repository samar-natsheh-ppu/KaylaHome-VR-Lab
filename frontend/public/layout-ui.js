// The desktop side panel for the layout: the pieces that have been placed and the name of the selected one.
import { el } from './dom.js';

export function mountLayoutPanel(root) {
  const list = el('ul');
  const hint = el('p', {}, 'To move a piece, click it, then click its new spot.');
  const chosen = el('p');
  root.replaceChildren(el('h2', {}, 'Layout'), hint, chosen, list);
  let items = [];
  let nameOf = () => '';
  let selectedId = null;

  function draw() {
    const current = items.find((item) => item.itemId === selectedId);
    chosen.textContent = `Selected: ${current ? nameOf(current.furnitureId) : 'nothing'}`;
    list.replaceChildren(...items.map((item, i) =>
      el('li', {}, `${i + 1}. ${nameOf(item.furnitureId)} at x ${item.posX}, z ${item.posZ}`
        + (item === current ? ' (selected)' : ''))));
  }
  draw();

  return {
    render(nextItems, nextNameOf) {
      items = nextItems;
      nameOf = nextNameOf;
      draw();
    },
    // A selection observer.
    showSelected(itemId) {
      selectedId = itemId;
      draw();
    },
  };
}
