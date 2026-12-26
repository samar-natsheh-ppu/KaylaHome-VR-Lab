import { api, session, onSessionChange, onCatalogChange } from './api.js';
import { el, message } from './dom.js';

// The catalog list (FR-03). It is read again from the database after sign-in and on "Refresh".
// With onPlace, a customer also gets a "Place" button on every available entry (FR-07).
// The planner shows a list; the administrator page passes `table` ({ element, body, row }) to show a table.
export function mountCatalog(root, { registry, onPlace, onLoad = () => {}, visible = () => Boolean(session.role), table }) {
  const list = table?.body ?? el('ul');
  const status = el('p', { className: 'msg' });
  const refresh = el('button', { type: 'button' }, 'Refresh catalog');
  let latest = 0; // only the newest request may change the screen

  function row(entry) {
    const size = `${entry.widthM} × ${entry.depthM} × ${entry.heightM} m`;
    const available = Boolean(registry.spec(entry.modelKey));
    if (table) return table.row(entry, available, size);
    const note = available ? size : 'unavailable: unknown 3D model';
    const item = el('li', {}, el('strong', {}, entry.name), ` (${entry.category}) — ${note}`);
    if (onPlace && available && session.role === 'Customer') {
      const place = el('button', { type: 'button' }, 'Place');
      place.addEventListener('click', () => onPlace(entry));
      item.append(' ', place);
    }
    return item;
  }

  async function load() {
    const mine = ++latest;
    refresh.disabled = true;
    message(status, 'Loading the catalog…');
    try {
      const entries = await api('GET', '/api/furniture');
      if (mine !== latest) return;
      list.replaceChildren(...entries.map(row));
      onLoad(entries);
      message(status, entries.length ? '' : 'The catalog is empty.');
    } catch (err) {
      if (mine === latest && !err.stale) message(status, err.message, true); // the old list stays on screen
    } finally {
      if (mine === latest) refresh.disabled = false;
    }
  }

  function render() {
    root.hidden = !visible();
    if (visible()) return void load();
    latest += 1; // drop any answer that is still on its way
    refresh.disabled = false;
    list.replaceChildren();
    onLoad([]);
    message(status, '');
  }
  refresh.addEventListener('click', load);
  onSessionChange(render);
  onCatalogChange(() => visible() && load());
  root.replaceChildren(el('h2', {}, 'Catalog'), refresh, table?.element ?? list, status);
  render();
}
