// The desktop side panel for the layout: the pieces that have been placed, the name of the selected one
// and the button that turns it.
import { el } from './dom.js';

export function mountLayoutPanel(root, { onRotate = () => {} } = {}) {
  const list = el('ul');
  const hint = el('p', {}, 'To move a piece, click it, then click its new spot.');
  const chosen = el('p');
  const rotate = el('button', { type: 'button', disabled: true }, 'Rotate 15°');
  rotate.addEventListener('click', () => onRotate());
  root.replaceChildren(el('h2', {}, 'Layout'), hint, chosen, rotate, list);
  let items = [];
  let nameOf = () => '';
  let selectedId = null;

  function draw() {
    const current = items.find((item) => item.itemId === selectedId);
    chosen.textContent = `Selected: ${current ? nameOf(current.furnitureId) : 'nothing'}`;
    list.replaceChildren(...items.map((item, i) =>
      el('li', {}, `${i + 1}. ${nameOf(item.furnitureId)} at x ${item.posX}, z ${item.posZ}`
        + (item.yawDeg ? `, turned ${item.yawDeg}°` : '')
        + (item === current ? ' (selected)' : ''))));
  }
  draw();

  return {
    render(nextItems, nextNameOf) {
      items = nextItems;
      nameOf = nextNameOf;
      draw();
    },
    // Set by a selection observer: without a selected piece there is nothing to turn.
    setCanRotate(can) {
      rotate.disabled = !can;
    },
    // A selection observer.
    showSelected(itemId) {
      selectedId = itemId;
      draw();
    },
  };
}
