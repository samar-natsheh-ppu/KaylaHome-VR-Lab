import { api, session, onSessionChange, onCatalogChange, catalogChanged } from './api.js';
import { el, message } from './dom.js';
import { createBusy } from './busy.js';
import { loadModelOptions } from './furniture-add-ui.js';

// The administrator's "Edit furniture" form (FR-05, UC-05): choose an entry, change its fields, save.
// The chosen entry can also be deleted after a confirmation (FR-06, UC-06).
// The returned element also has choose(), deleteEntry() and showEntries(), used by the administrator page.
// Hidden for everybody else; the server checks the role, the values, the model rule and the references again.
export function createEditFurnitureForm() {
  const choice = el('select', { name: 'entry', required: true });
  const name = el('input', { type: 'text', name: 'name', required: true, maxLength: 100 });
  const category = el('input', { type: 'text', name: 'category', required: true, maxLength: 50 });
  const model = el('select', { name: 'modelKey', required: true });
  const save = el('button', { type: 'submit' }, 'Save changes');
  const remove = el('button', { type: 'button' }, 'Delete entry');
  const status = el('p', { className: 'msg' });
  const form = el('form', {},
    el('label', {}, 'Entry to edit', choice),
    el('label', {}, 'New name', name),
    el('label', {}, 'New category', category),
    el('label', {}, 'Approved 3D model', model),
    save, ' ', remove);
  const root = el('div', {}, el('h3', {}, 'Edit furniture'), form, status);
  const busy = createBusy((on) => { save.disabled = on; remove.disabled = on; choice.disabled = on; });
  let entries = [];
  let modelsLoaded = false;
  let latest = 0; // only the newest list request may change the screen

  function fill() {
    const entry = entries.find((f) => f.furnitureId === choice.value);
    name.value = entry?.name ?? '';
    category.value = entry?.category ?? '';
    model.value = entry?.modelKey ?? '';
    message(status, '');
  }

  function clearChoice() {
    choice.value = '';
    fill();
  }

  function showEntries(list) {
    const chosen = choice.value;
    entries = list;
    choice.replaceChildren(
      el('option', { value: '' }, 'Choose an entry'),
      ...list.map((f) => el('option', { value: f.furnitureId }, `${f.name} (${f.category}, ${f.modelKey})`)));
    const stillThere = list.some((f) => f.furnitureId === chosen);
    choice.value = stillThere ? chosen : '';
    if (chosen && !stillThere) fill();
  }

  function choose(furnitureId) {
    if (busy.running()) return; // the answer of a running save must not land in another entry's fields
    choice.value = furnitureId;
    fill();
    name.focus?.();
  }

  // UC-06: ask first, then delete. `report` shows the result next to the button that was pressed.
  function deleteEntry(entry, report = (text, isError) => message(status, text, isError)) {
    if (busy.running()) return;
    if (!globalThis.confirm(`Delete "${entry.name}" from the catalog? This cannot be undone.`)) return;
    busy(async () => {
      report('Deleting…');
      try {
        await api('DELETE', `/api/furniture/${entry.furnitureId}`);
        if (choice.value === entry.furnitureId) clearChoice();
        report(`Deleted "${entry.name}".`);
        catalogChanged();
      } catch (err) {
        if (err.stale) return;
        const gone = err.status === 404; // somebody else deleted it first
        if (gone && choice.value === entry.furnitureId) clearChoice();
        report(err.message, true); // a used entry (409) stays chosen, with what was typed
        if (gone) catalogChanged();
      }
    });
  }

  // Reads the entries again. What was typed stays, unless the chosen entry is gone.
  async function loadEntries() {
    const mine = ++latest;
    try {
      if (!modelsLoaded) {
        await loadModelOptions(model);
        modelsLoaded = true;
      }
      const list = await api('GET', '/api/furniture');
      if (mine !== latest) return;
      showEntries(list);
    } catch (err) {
      if (mine === latest && !err.stale) message(status, 'cannot load the catalog; sign in again to retry', true);
    }
  }

  choice.addEventListener('change', fill);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    busy(async () => {
      message(status, 'Saving…');
      try {
        const entry = await api('PUT', `/api/furniture/${choice.value}`,
          { name: name.value, category: category.value, modelKey: model.value });
        name.value = entry.name;
        category.value = entry.category;
        message(status, `Saved "${entry.name}".`);
        catalogChanged();
      } catch (err) {
        if (!err.stale) message(status, err.message, true); // what was typed stays in the form
      }
    });
  });

  remove.addEventListener('click', () => {
    if (busy.running()) return;
    const entry = entries.find((f) => f.furnitureId === choice.value);
    if (!entry) return void message(status, 'Choose an entry to delete.', true);
    deleteEntry(entry);
  });

  function render() {
    root.hidden = session.role !== 'Administrator';
    if (!root.hidden) return void loadEntries();
    latest += 1;
    entries = [];
    choice.replaceChildren();
    form.reset();
    message(status, '');
  }
  onSessionChange(render);
  onCatalogChange(() => session.role === 'Administrator' && loadEntries());
  render();
  return Object.assign(root, { choose, deleteEntry, showEntries });
}
