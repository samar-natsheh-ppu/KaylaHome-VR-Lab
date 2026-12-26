// Saving the room as a new design (FR-11, UC-11), or updating the saved design that is being edited (FR-13,
// UC-13): a name and buttons on the page, and buttons in the VR menu. The server checks everything again. A
// failed save or update leaves the room as it is (BR-07).
import { api, session, onSessionChange } from './api.js';
import { el, message } from './dom.js';
import { createBusy } from './busy.js';
import { textPlane } from './xr-menu.js';

// A headset has no keyboard: without a typed name, the design is named after the time of saving.
export const automaticName = (date) => `Living room ${date.toLocaleString('en-GB',
  { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' })}`;

// menu: the VR menu; say(text, isError): the line over the 3D view; onSaved(ids): the pieces got new IDs;
// editRoot: where "Update design" stands while a saved design is being edited; onUpdated(): that design changed;
// onMissing(): it is not on the server any more.
export function mountDesignSave(root, {
  layout, menu, say, onSaved, editRoot = el('div'), onUpdated = () => {}, onMissing = () => {},
  newId = () => crypto.randomUUID(), now = () => Date.now(),
}) {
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

  const editing = el('p');
  const updateButton = el('button', { type: 'button' }, 'Update design');
  editRoot.replaceChildren(editing, updateButton);

  const vrUpdate = textPlane(0.34, 0.085, '#2f6b45');
  vrUpdate.position.set(0.18, 0.5, 0);
  vrUpdate.userData.target = { type: 'button', action: 'update' };
  vrUpdate.userData.write('Update design');
  menu.group.add(vrUpdate);

  // The saved design that the room belongs to: opened from the list, or just saved from this room. null: none.
  let current = null;
  function showCurrent() {
    const shown = session.role === 'Customer' && current !== null;
    editRoot.hidden = !shown;
    vrUpdate.visible = shown;
    editing.textContent = shown
      ? `Editing "${current.name}". "Update design" changes it; "Save design" makes a new copy.` : '';
  }

  // One request at a time: a second click or pinch while saving or updating does nothing.
  const busy = createBusy((on) => {
    button.disabled = on;
    updateButton.disabled = on;
    if (on) return;
    vrButton.userData.write('Save design');
    vrUpdate.userData.write('Update design');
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
      vrButton.userData.write('Saving…');
      report('Saving…');
      try {
        const design = await api('POST', '/api/designs', { name: designName, items });
        savedAt = now();
        // A design that was opened while this request ran is not this save's room: it keeps its own IDs.
        const sameRoom = room === layout.generation();
        onSaved(sameRoom ? ids : new Map());
        if (sameRoom) { // from now on this room is that design
          current = { designId: design.designId, name: design.name };
          showCurrent();
        }
        report(`Saved "${design.name}" with ${design.items.length} piece(s).`);
      } catch (err) {
        // 401: the session ended, and the page says so. A stale answer belongs to an ended session.
        if (err.stale || err.status === 401) return;
        report(`Not saved: ${err.message}. Your room is unchanged.`, true);
      }
    });
  }

  function update(designName) {
    if (session.role !== 'Customer' || !current) return undefined;
    return busy(async () => {
      const target = current;
      vrUpdate.userData.write('Updating…');
      report('Updating…');
      try {
        // The pieces keep their IDs (NFR-05); a piece placed since then already has its own.
        const design = await api('PUT', `/api/designs/${encodeURIComponent(target.designId)}`,
          { name: designName, items: layout.items() });
        if (current === target) { // nothing else was opened meanwhile
          current = { designId: design.designId, name: design.name };
          showCurrent();
        }
        report(`Updated "${design.name}" with ${design.items.length} piece(s).`);
        onUpdated();
      } catch (err) {
        if (err.stale || err.status === 401) return;
        if (err.status !== 404) {
          report(`Not updated: ${err.message}. Your room is unchanged.`, true);
          return;
        }
        if (current === target) {
          current = null;
          showCurrent();
        }
        report('Not updated: this design is no longer saved. Your room is unchanged; "Save design" keeps it.', true);
        onMissing();
      }
    });
  }

  updateButton.addEventListener('click', () => update(name.value));
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    save(name.value);
  });

  function render() {
    root.hidden = session.role !== 'Customer';
    vrButton.visible = session.role === 'Customer';
    showCurrent(); // an expired session keeps the room, so it keeps what was being edited too
    message(status, '');
  }
  onSessionChange(render);
  render();

  return {
    // A hidden button must not be hit by a ray: the menu is hidden outside VR, the button without a customer.
    vrButtons: () => (menu.group.visible ? [vrButton, vrUpdate].filter((b) => b.visible) : []),
    // The room now holds this saved design: "Update design" changes it.
    setCurrent({ designId, name: designName }) {
      current = { designId, name: designName };
      name.value = designName;
      showCurrent();
    },
    // That design was deleted: the room stays, but there is nothing to update any more.
    forget(designId) {
      if (current?.designId !== designId) return;
      current = null;
      showCurrent();
    },
    // Called together with the room, when it is thrown away.
    clearName() {
      name.value = '';
      current = null;
      showCurrent();
    },
    saveFromVR: () => save(name.value?.trim() ? name.value : automaticName(new Date(now()))),
    updateFromVR: () => update(name.value?.trim() ? name.value : current?.name),
  };
}
