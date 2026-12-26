// The administrator's page (admin.html). It is a separate page: no 3D room, no Three.js and no VR.
import { mountAccount } from './auth-ui.js';
import { adminViews, mountAdmin } from './admin-ui.js';
import { el } from './dom.js';

// Sign-in is mounted first, so it never waits for (or fails with) the rest of the page.
mountAccount(document.getElementById('account'), { views: adminViews, canRegister: false });

const root = document.getElementById('admin');
try {
  const { models } = await (await fetch('/shared/approved-models.json')).json();
  mountAdmin(root, { models });
} catch {
  root.replaceChildren(el('p', { className: 'msg error' }, 'Cannot load the approved models. Reload the page.'));
}
