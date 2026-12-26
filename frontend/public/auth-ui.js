import { api, session, signIn, signOut, onSessionChange } from './api.js';
import { el, message } from './dom.js';
import { createBusy } from './busy.js';
import { createAddFurnitureForm } from './furniture-add-ui.js';
import { createEditFurnitureForm } from './furniture-edit-ui.js';

// What each role sees after signing in (UC-02). The functions of each area are added by later tasks.
export const roleViews = {
  Customer: { title: 'Customer area', text: 'Your room is shown beside this panel.' },
  Administrator: { title: 'Administrator area', text: 'You are signed in as the catalog administrator.' },
};

// The account panel: register and sign in when signed out; who you are, your role area and sign out when signed in.
export function mountAccount(root) {
  const email = el('input', { type: 'email', name: 'email', required: true, autocomplete: 'username' });
  const password = el('input', { type: 'password', name: 'password', required: true, minLength: 12, autocomplete: 'current-password' });
  const status = el('p', { className: 'msg' });
  const register = el('button', { type: 'button' }, 'Register');
  const enter = el('button', { type: 'submit' }, 'Sign in');
  const form = el('form', {},
    el('label', {}, 'Email', email),
    el('label', {}, 'Password (12+ characters)', password),
    enter, register);
  const who = el('span');
  const out = el('button', { type: 'button' }, 'Sign out');
  const title = el('h3');
  const about = el('p');
  const signedIn = el('div', {}, title, about, who, ' ', out);
  // One request at a time: the buttons are disabled until the server answers.
  const busy = createBusy((on) => { enter.disabled = on; register.disabled = on; });

  const attempt = (waiting, work) => busy(async () => {
    message(status, waiting);
    try {
      await work();
    } catch (err) {
      if (!err.stale) message(status, err.message, true);
    }
  });

  form.addEventListener('submit', (event) => {
    event.preventDefault();
    attempt('Signing in…', async () => {
      await signIn(email.value, password.value);
      form.reset();
      message(status, '');
    });
  });
  register.addEventListener('click', () => {
    if (!form.reportValidity()) return;
    attempt('Creating the account…', async () => {
      await api('POST', '/api/auth/register', { email: email.value, password: password.value });
      message(status, 'Account created. You can sign in now.');
    });
  });
  out.addEventListener('click', signOut);

  function render() {
    form.hidden = Boolean(session.role);
    signedIn.hidden = !session.role;
    who.textContent = session.role ? `${session.email} (${session.role})` : '';
    title.textContent = roleViews[session.role]?.title ?? '';
    about.textContent = roleViews[session.role]?.text ?? '';
  }
  onSessionChange(render);
  render();
  root.replaceChildren(el('h2', {}, 'Account'), form, signedIn, status, createAddFurnitureForm(), createEditFurnitureForm());
}
