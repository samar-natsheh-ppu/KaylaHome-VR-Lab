import { api, session, signIn, signOut, onSessionChange } from './api.js';
import { el, message } from './dom.js';
import { createBusy } from './busy.js';

// What each role sees after signing in on the planner page (UC-02). The administrator manages the catalog
// on a page of their own (admin.html).
export const roleViews = {
  Customer: { title: 'Customer area', text: 'Your room is shown beside this panel.' },
  Administrator: { title: 'Administrator area', text: 'You are signed in as the catalog administrator.', link: '/admin.html' },
};

// The account panel: register and sign in when signed out; who you are, your role area and sign out when signed in.
// The administrator page uses it with its own texts and without "Register" (new accounts are customers).
export function mountAccount(root, { views = roleViews, canRegister = true } = {}) {
  const email = el('input', { type: 'email', name: 'email', required: true, autocomplete: 'username' });
  const password = el('input', { type: 'password', name: 'password', required: true, minLength: 12, autocomplete: 'current-password' });
  const status = el('p', { className: 'msg' });
  const register = el('button', { type: 'button' }, 'Register');
  const enter = el('button', { type: 'submit' }, 'Sign in');
  const form = el('form', {},
    el('label', {}, 'Email', email),
    el('label', {}, 'Password (12+ characters)', password),
    enter, ...(canRegister ? [register] : []));
  const who = el('span');
  const out = el('button', { type: 'button' }, 'Sign out');
  const title = el('h3');
  const about = el('p');
  const link = el('a', { href: '/admin.html' }, 'Open the administrator page');
  // The sign-in is kept in memory only, so the other page asks for it again.
  const onward = el('p', {}, link, ' (you sign in there again)');
  const signedIn = el('div', {}, title, about, onward, who, ' ', out);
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
    title.textContent = views[session.role]?.title ?? '';
    about.textContent = views[session.role]?.text ?? '';
    onward.hidden = !views[session.role]?.link;
  }
  onSessionChange(render);
  render();
  root.replaceChildren(el('h2', {}, 'Account'), form, signedIn, status);
}
