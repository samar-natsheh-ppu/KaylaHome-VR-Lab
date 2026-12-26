import { api, session, onSessionChange, onCatalogChange, catalogChanged } from './api.js';
import { el, message } from './dom.js';
import { createBusy } from './busy.js';
import { loadModelOptions } from './furniture-add-ui.js';

// The administrator's "Edit furniture" form (FR-05, UC-05): choose an entry, change its fields, save.
// Hidden for everybody else; the server checks the role, the values and the model rule again.
export function createEditFurnitureForm() {
  const choice = el('select', { name: 'entry', required: true });
  const name = el('input', { type: 'text', name: 'name', required: true, maxLength: 100 });
  const category = el('input', { type: 'text', name: 'category', required: true, maxLength: 50 });
  const model = el('select', { name: 'modelKey', required: true });
  const save = el('button', { type: 'submit' }, 'Save changes');
  const status = el('p', { className: 'msg' });
  const form = el('form', {},
    el('label', {}, 'Entry to edit', choice),
    el('label', {}, 'New name', name),
    el('label', {}, 'New category', category),
    el('label', {}, 'Approved 3D model', model),
    save);
  const root = el('div', {}, el('h3', {}, 'Edit furniture'), form, status);
  const busy = createBusy((on) => { save.disabled = on; choice.disabled = on; });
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
      const chosen = choice.value;
      entries = list;
      choice.replaceChildren(
        el('option', { value: '' }, 'Choose an entry'),
        ...list.map((f) => el('option', { value: f.furnitureId }, `${f.name} (${f.category}, ${f.modelKey})`)));
      const stillThere = list.some((f) => f.furnitureId === chosen);
      choice.value = stillThere ? chosen : '';
      if (chosen && !stillThere) fill();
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
  return root;
}
