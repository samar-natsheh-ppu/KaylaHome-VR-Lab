// Small helper for the REST API. Errors become ApiError with the server's message.
export class ApiError extends Error {
  constructor(status, message, stale = false) {
    super(message);
    this.status = status;
    this.stale = stale; // true: the answer belongs to a session that has ended; callers ignore it
  }
}

// The sign-in token is kept only in memory (never in storage), so closing or reloading the page signs out.
let token = null;
let epoch = 0; // grows every time somebody signs in or out
export const session = { role: null, email: null };
const listeners = new Set();
export const onSessionChange = (listener) => listeners.add(listener);
// Told when this page changes the catalog, so the list on screen is read again.
const catalogListeners = new Set();
export const onCatalogChange = (listener) => catalogListeners.add(listener);
export const catalogChanged = () => catalogListeners.forEach((listener) => listener());

// `expired` is true when the server refused the token: then the unsaved room is kept for its owner (BR-07).
function setSession(next, { expired = false } = {}) {
  epoch += 1;
  token = next?.token ?? null;
  session.role = next?.role ?? null;
  session.email = next?.email ?? null;
  listeners.forEach((listener) => listener(session, { expired }));
}

export async function signIn(email, password) {
  const { accessToken, role } = await api('POST', '/api/auth/login', { email, password });
  setSession({ token: accessToken, role, email: email.trim().toLowerCase() });
}
export const signOut = () => setSession(null);

export async function api(method, url, body) {
  const sentIn = epoch;
  const sentWithToken = Boolean(token);
  // If the session changed while we waited (sign out, another user, expiry), nothing in this answer may
  // reach the screen or end the new session.
  const stillCurrent = () => {
    if (sentIn !== epoch) throw new ApiError(0, 'the session changed', true);
  };
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  let res;
  try {
    res = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    stillCurrent();
    throw new ApiError(0, 'cannot reach the server');
  }
  const data = res.status === 204 ? null : await res.json().catch(() => null);
  stillCurrent();
  if (!res.ok) {
    if (res.status === 401 && sentWithToken) setSession(null, { expired: true }); // the token expired
    throw new ApiError(res.status, data?.error ?? `request failed (${res.status})`);
  }
  return data;
}
