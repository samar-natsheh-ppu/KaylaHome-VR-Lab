import { api } from './api.js';
import { el, message } from './dom.js';

// The account panel. It draws the register form inside the given element.
export function mountAccount(root) {
  const email = el('input', { type: 'email', name: 'email', required: true, autocomplete: 'username' });
  const password = el('input', { type: 'password', name: 'password', required: true, minLength: 12, autocomplete: 'current-password' });
  const status = el('p', { className: 'msg' });
  const submit = el('button', { type: 'submit' }, 'Register');
  const form = el('form', {},
    el('label', {}, 'Email', email),
    el('label', {}, 'Password (12+ characters)', password),
    submit,
    status);

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    submit.disabled = true; // one request at a time, until the server answers
    message(status, 'Creating the account…');
    try {
      await api('POST', '/api/auth/register', { email: email.value, password: password.value });
      message(status, 'Account created.');
      form.reset();
    } catch (err) {
      message(status, err.message, true);
    } finally {
      submit.disabled = false;
    }
  });
  root.replaceChildren(el('h2', {}, 'Account'), form);
}
