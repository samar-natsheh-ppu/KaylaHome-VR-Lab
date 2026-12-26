// The desktop side panel for the layout: the pieces that have been placed.
import { el } from './dom.js';

export function mountLayoutPanel(root) {
  const list = el('ul');
  root.replaceChildren(el('h2', {}, 'Layout'), list);

  return {
    render(items, nameOf) {
      list.replaceChildren(...items.map((item, i) =>
        el('li', {}, `${i + 1}. ${nameOf(item.furnitureId)} at x ${item.posX}, z ${item.posZ}`)));
    },
  };
}
