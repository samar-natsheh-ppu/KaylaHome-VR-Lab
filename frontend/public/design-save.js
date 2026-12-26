// Saving the room as a new design (FR-11, UC-11): a name and a button on the page, and a button in the VR
// menu. The server checks everything again. A failed save leaves the room as it is (BR-07).
import { api, session, onSessionChange } from './api.js';
import { el, message } from './dom.js';
import { createBusy } from './busy.js';
import { textPlane } from './xr-menu.js';

// A headset has no keyboard: without a typed name, the design is named after the time of saving.
export const automaticName = (date) => `Living room ${date.toLocaleString('en-GB',
  { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;

// menu: the VR menu; say(text, isError): the line over the 3D view; onSaved(ids): the pieces got new IDs.
export function mountDesignSave(root, { layout, menu, say, onSaved, newId = () => crypto.randomUUID(), now = () => Date.now() }) {
  const name = el('input', { type: 'text', name: 'designName', required: true, maxLength: 100 });
  const button = el('button', { type: 'submit' }, 'Save design');
  const status = el('p', { className: 'msg' });
  const form = el('form', {}, el('label', {}, 'Design name', name), button);
  root.replaceChildren(el('h2', {}, 'Save'), form, status);

  const vrButton = textPlane(0.34, 0.085, '#2f6b45');
  vrButton.position.set(0.18, 0.31, 0);
  vrButton.userData.target = { type: 'button', action: 'save' };
  vrButton.userData.write('Save design');
  menu.group.add(vrButton);

  // One request at a time: a second click or pinch while saving does nothing.
  const busy = createBusy((on) => {
    button.disabled = on;
    vrButton.userData.write(on ? 'Saving…' : 'Save design');
  });
  let savedAt = -Infinity;

  function report(text, isError = false) {
    message(status, text, isError);
    say(text, isError);
    menu.setStatus(text);
  }

  function save(designName) {
    // The second click of a double click can arrive after a quick answer: it must not save a second copy.
    if (session.role !== 'Customer' || now() - savedAt < 1000) return undefined;
    return busy(async () => {
      // A new design gets its own piece IDs; the room takes them over only when the save succeeded.
      const ids = new Map(layout.items().map((item) => [item.itemId, newId()]));
      const room = layout.generation();
      const items = layout.items().map((item) => ({ ...item, itemId: ids.get(item.itemId) }));
      report('Saving…');
      try {
        const design = await api('POST', '/api/designs', { name: designName, items });
        savedAt = now();
        // A design that was opened while this request ran is not this save's room: it keeps its own IDs.
        onSaved(room === layout.generation() ? ids : new Map());
        report(`Saved "${design.name}" with ${design.items.length} piece(s).`);
      } catch (err) {
        // 401: the session ended, and the page says so. A stale answer belongs to an ended session.
        if (err.stale || err.status === 401) return;
        report(`Not saved: ${err.message}. Your room is unchanged.`, true);
      }
    });
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    save(name.value);
  });

  function render() {
    root.hidden = session.role !== 'Customer';
    vrButton.visible = session.role === 'Customer';
    message(status, '');
  }
  onSessionChange(render);
  render();

  return {
    // A hidden button must not be hit by a ray: the menu is hidden outside VR, the button without a customer.
    vrButtons: () => (menu.group.visible && vrButton.visible ? [vrButton] : []),
    // Called together with the room, when it is thrown away.
    clearName() {
      name.value = '';
    },
    saveFromVR: () => save(name.value?.trim() ? name.value : automaticName(new Date(now()))),
  };
}
