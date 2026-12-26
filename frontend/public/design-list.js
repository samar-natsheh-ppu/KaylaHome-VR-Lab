// The customer's saved designs (FR-12, UC-12): a list on the page and in the VR menu, and opening one of them
// into the room. The server sends only this customer's designs. Nothing here changes what is stored.
import { BoxGeometry, Group, Mesh, MeshBasicMaterial } from 'three';
import { api, session, onSessionChange } from './api.js';
import { el, message } from './dom.js';
import { textPlane } from './xr-menu.js';

const savedAt = (iso) => new Date(iso).toLocaleString('en-GB',
  { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit', second: '2-digit' });
// A VR button has one short line.
const short = (text, max) => ([...text].length > max ? `${[...text].slice(0, max - 1).join('')}…` : text);

// The VR list stands to the left of the catalog buttons: a title, then columns of eight designs.
const ROWS = 8;
const WIDTH = 0.5;
const COLUMN = 0.52;
const FIRST_X = -0.62;
const TOP = 0.31;
const STEP = 0.095;
// The list closes when a design is opened. For this long, a second quick pinch must not reach the room behind it.
const STRAY_MS = 800;

// menu: the VR menu; say(text, isError): the line over the 3D view; knows(furnitureId): the catalog has it;
// onCatalog(entries): a newer catalog was read; onOpened(design): the room now holds that design.
export function mountDesignList(root, { layout, menu, say, knows, onCatalog, onOpened, now = () => Date.now() }) {
  const list = el('ul');
  const status = el('p', { className: 'msg' });
  const refresh = el('button', { type: 'button' }, 'Refresh designs');
  root.replaceChildren(el('h2', {}, 'My designs'),
    el('p', {}, 'Opening a design replaces the room on screen. Save first to keep your changes.'), refresh, list, status);

  const toggle = textPlane(0.34, 0.085, '#35507a');
  toggle.position.set(0.18, 0.405, 0);
  toggle.userData.target = { type: 'button', action: 'designs' };
  toggle.userData.write('My designs');
  menu.group.add(toggle);

  const panel = new Group();
  panel.visible = false;
  const title = textPlane(WIDTH, 0.085, '#10121a');
  title.position.set(FIRST_X, TOP, 0);
  title.userData.target = { type: 'button', action: 'reload-designs' }; // the retry button in VR
  // Behind the buttons, so that a pinch between two of them never reaches the room behind the list.
  const backing = new Mesh(new BoxGeometry(1, 1, 0.002), new MeshBasicMaterial({ color: 0x1b1e27 }));
  backing.userData.target = { type: 'panel' };
  panel.add(backing, title);
  menu.group.add(panel);
  let buttons = [];
  let designs = [];
  let latestList = 0; // only the newest list request may change the list
  let latestOpen = 0; // only the newest choice may change the room
  let closedAt = -Infinity; // when opening a design closed the VR list

  function drawVr(note) {
    for (const button of buttons) {
      panel.remove(button);
      button.geometry.dispose();
      button.material.map.dispose();
      button.material.dispose();
    }
    buttons = designs.map((design, i) => {
      const button = textPlane(WIDTH, 0.085, '#35507a');
      button.position.set(FIRST_X - Math.floor(i / ROWS) * COLUMN, TOP - (1 + (i % ROWS)) * STEP, 0);
      button.userData.target = { type: 'button', action: 'open-design', design };
      button.userData.write(`${short(design.name, 14)} · ${savedAt(design.updatedAt)}`);
      panel.add(button);
      return button;
    });
    title.userData.write(note);
    const columns = Math.max(1, Math.ceil(designs.length / ROWS));
    const width = WIDTH + (columns - 1) * COLUMN + 0.04;
    const height = (ROWS + 1) * STEP + 0.02;
    backing.scale.set(width, height, 1);
    backing.position.set(FIRST_X + WIDTH / 2 + 0.02 - width / 2, TOP + STEP / 2 + 0.01 - height / 2, -0.006);
  }

  function draw() {
    list.replaceChildren(...designs.map((design) => {
      const open = el('button', { type: 'button' }, 'Open');
      open.addEventListener('click', () => openDesign(design));
      return el('li', {}, el('strong', {}, design.name), ` — saved ${savedAt(design.updatedAt)} `, open);
    }));
  }

  function listStatus(text, isError = false, note = text) {
    message(status, text, isError);
    drawVr(note);
  }

  async function load() {
    if (session.role !== 'Customer') return;
    const mine = ++latestList;
    refresh.disabled = true;
    listStatus('Loading your designs…', false, 'Loading…');
    try {
      const answer = await api('GET', '/api/designs');
      if (mine !== latestList) return;
      if (!Array.isArray(answer)) throw new Error('the server sent an unreadable list');
      designs = answer;
      draw();
      listStatus(designs.length ? '' : 'You have no saved designs yet.', false,
        designs.length ? 'Pinch a design' : 'No saved designs yet');
    } catch (err) {
      // The list that is already on screen stays. 401: the session ended, and the page says so.
      if (mine === latestList && !err.stale && err.status !== 401) {
        listStatus(`Could not load your designs: ${err.message}. Press "Refresh designs" to try again.`, true,
          'Not loaded. Pinch to retry');
      }
    } finally {
      if (mine === latestList) refresh.disabled = false;
    }
  }

  function report(text, isError = false) {
    say(text, isError);
    menu.setStatus(text);
  }

  // UC-12: the room is replaced only after the whole answer was read and checked.
  async function openDesign({ designId, name }) {
    if (session.role !== 'Customer') return;
    const mine = ++latestOpen;
    report(`Opening "${name}"…`);
    try {
      const design = await api('GET', `/api/designs/${encodeURIComponent(designId)}`);
      if (mine !== latestOpen) return;
      if (design?.designId !== designId || typeof design.name !== 'string' || !Array.isArray(design.items)) {
        throw new Error('the server sent an unreadable design');
      }
      const known = () => design.items.every((item) => knows(item?.furnitureId));
      if (!known()) {
        // The catalog on screen can be older than the design, so it is read again.
        const entries = await api('GET', '/api/furniture');
        if (mine !== latestOpen) return;
        if (!Array.isArray(entries)) throw new Error('the server sent an unreadable catalog');
        onCatalog(entries);
        if (!known()) throw new Error('it uses furniture that is not in the catalog');
      }
      const result = layout.replace(design.items);
      if (!result.ok) throw new Error(result.reason);
      onOpened(design);
      if (panel.visible) closedAt = now();
      panel.visible = false;
      report(`Opened "${design.name}" with ${design.items.length} piece(s).`
        + (result.unavailable ? ` ${result.unavailable} of them cannot be shown: unknown 3D model.` : ''));
    } catch (err) {
      if (mine !== latestOpen || err.stale || err.status === 401) return;
      report(`Not opened: ${err.message}. Your room is unchanged.`, true);
      if (err.status === 404) load(); // it is no longer there: show the list as it is now
    }
  }

  refresh.addEventListener('click', load);

  function render() {
    const customer = session.role === 'Customer';
    root.hidden = !customer;
    toggle.visible = customer;
    // Whatever was asked for in the earlier session is dropped, and its list is not shown to anyone else.
    latestList += 1;
    latestOpen += 1;
    designs = [];
    panel.visible = false;
    refresh.disabled = false;
    draw();
    listStatus('');
    if (customer) load();
  }
  onSessionChange(render);
  render();

  return {
    reload: load,
    // Hidden buttons must not be hit by a ray, so they are given out only while they are on screen.
    vrButtons: () => (menu.group.visible && toggle.visible
      ? [toggle, ...(panel.visible ? [backing, title, ...buttons] : [])]
      : []),
    // True when the pointed target belongs to this list, so nothing else acts on it.
    handle(target) {
      if (target?.type === 'panel') return true;
      const room = !target || target.type === 'floor' || target.type === 'item';
      if (room && now() - closedAt < STRAY_MS) return true;
      if (target?.action === 'designs') {
        panel.visible = !panel.visible;
        if (panel.visible) load(); // every opening reads the list again
        return true;
      }
      if (target?.action === 'reload-designs') {
        load();
        return true;
      }
      if (target?.action === 'open-design') {
        openDesign(target.design);
        return true;
      }
      return false;
    },
  };
}
