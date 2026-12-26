// The desktop side panel for the layout: the pieces that have been placed.
import { el } from './dom.js';

export function mountLayoutPanel(root) {
  const list = el('ul');
  const hint = el('p', {}, 'To move a piece, click it, then click its new spot.');
  root.replaceChildren(el('h2', {}, 'Layout'), hint, list);

  return {
    render(items, nameOf, selectedId) {
      list.replaceChildren(...items.map((item, i) =>
        el('li', {}, `${i + 1}. ${nameOf(item.furnitureId)} at x ${item.posX}, z ${item.posZ}`
          + (item.itemId === selectedId ? ' (selected)' : ''))));
    },
  };
}
