// The catalog administration (FR-03 to FR-06): the catalog as a table, with the existing add, edit and
// delete functions around it. Hiding is only for convenience: the server checks the role on every request.
import { session, onSessionChange } from './api.js';
import { el, message } from './dom.js';
import { mountCatalog } from './catalog-ui.js';
import { createAddFurnitureForm } from './furniture-add-ui.js';
import { createEditFurnitureForm } from './furniture-edit-ui.js';

// What the account box of this page says after signing in.
export const adminViews = {
  Customer: {
    title: 'No access',
    text: 'This page is for the catalog administrator. You are signed in with a customer account.',
  },
  Administrator: { title: 'Signed in', text: 'You manage the furniture that customers can place.' },
};

export function mountAdmin(root, { models }) {
  const isAdmin = () => session.role === 'Administrator';
  const add = createAddFurnitureForm();
  const edit = createEditFurnitureForm();
  const outcome = el('p', { className: 'msg' }); // what the Delete buttons of the table did
  const body = el('tbody');
  const table = el('table', {},
    el('thead', {}, el('tr', {}, ...['Name', 'Category', '3D model', 'Size (W × D × H)', 'Actions'].map((t) => el('th', {}, t)))),
    body);

  function row(entry, available, size) {
    const change = el('button', { type: 'button' }, 'Edit');
    const remove = el('button', { type: 'button' }, 'Delete');
    change.addEventListener('click', () => {
      message(outcome, '');
      edit.choose(entry.furnitureId);
    });
    remove.addEventListener('click', () => edit.deleteEntry(entry,
      (text, isError) => message(outcome, isError ? `${entry.name}: ${text}` : text, isError)));
    return el('tr', {},
      el('td', {}, entry.name),
      el('td', {}, entry.category),
      el('td', {}, available ? entry.modelKey : `${entry.modelKey} (unavailable)`),
      el('td', {}, size),
      el('td', { className: 'actions' }, change, remove));
  }

  const catalog = el('section', { className: 'card' });
  mountCatalog(catalog, {
    registry: { spec: (modelKey) => models.find((m) => m.modelKey === modelKey) ?? null },
    visible: isAdmin,
    table: { element: table, body, row },
    onLoad: (entries) => isAdmin() && edit.showEntries(entries), // "Refresh" updates the edit list too
  });
  catalog.append(outcome);

  add.className = 'card';
  edit.className = 'card';
  const dashboard = el('div', { className: 'dashboard' }, catalog, el('div', {}, add, edit));

  function render() {
    dashboard.hidden = !isAdmin();
    if (dashboard.hidden) message(outcome, '');
  }
  onSessionChange(render);
  render();
  root.replaceChildren(dashboard);
}
