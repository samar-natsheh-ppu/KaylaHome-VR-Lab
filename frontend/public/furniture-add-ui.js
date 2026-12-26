import { api, session, onSessionChange, catalogChanged } from './api.js';
import { el, message } from './dom.js';
import { createBusy } from './busy.js';

// Fills a <select> with the approved models (BR-05). Also used by the edit form.
export async function loadModelOptions(select) {
  const { models } = await (await fetch('/shared/approved-models.json')).json();
  select.replaceChildren(
    el('option', { value: '' }, 'Choose a model'),
    ...models.map((m) => el('option', { value: m.modelKey }, `${m.name} (${m.widthM} × ${m.depthM} × ${m.heightM} m)`)));
}

// The administrator's "Add furniture" form (FR-04, UC-04). Hidden for everybody else; the server checks the
// role and the values again.
export function createAddFurnitureForm() {
  const name = el('input', { type: 'text', name: 'name', required: true, maxLength: 100 });
  const category = el('input', { type: 'text', name: 'category', required: true, maxLength: 50 });
  const model = el('select', { name: 'modelKey', required: true });
  const add = el('button', { type: 'submit' }, 'Add furniture');
  const status = el('p', { className: 'msg' });
  const form = el('form', {},
    el('label', {}, 'Name', name),
    el('label', {}, 'Category', category),
    el('label', {}, 'Approved 3D model', model),
    add);
  const root = el('div', {}, el('h3', {}, 'Add furniture'), form, status);
  const busy = createBusy((on) => { add.disabled = on; });
  let loaded = false;

  async function loadModels() {
    try {
      await loadModelOptions(model);
      loaded = true;
    } catch {
      message(status, 'cannot load the approved models; sign in again to retry', true);
    }
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    busy(async () => {
      message(status, 'Adding…');
      try {
        const entry = await api('POST', '/api/furniture', { name: name.value, category: category.value, modelKey: model.value });
        form.reset();
        message(status, `Added "${entry.name}".`);
        catalogChanged();
      } catch (err) {
        if (!err.stale) message(status, err.message, true); // what was typed stays in the form
      }
    });
  });

  function render() {
    root.hidden = session.role !== 'Administrator';
    if (!root.hidden) return void (loaded || loadModels());
    form.reset();
    message(status, '');
  }
  onSessionChange(render);
  render();
  return root;
}
