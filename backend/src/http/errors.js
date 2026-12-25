// One error type for the whole API. Services throw it; errorHandler turns it into JSON.
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Express 4 does not catch errors from async handlers by itself.
export const wrap = (handler) => (req, res, next) => handler(req, res, next).catch(next);

export function notFound(_req, res) {
  res.status(404).json({ error: 'not found' });
}

export function errorHandler(err, _req, res, _next) {
  // express.json() reports broken or too large bodies with a status in the 4xx range.
  const status = err.status >= 400 && err.status < 500 ? err.status : 500;
  if (status === 500) console.error('unexpected error:', err.message); // never log bodies or credentials
  // The messages of express.json() errors quote the request body, which may hold a password: never send them.
  const fromBodyParser = Boolean(err.type);
  res.status(status).json({ error: status === 500 ? 'server error' : fromBodyParser ? 'invalid request body' : err.message });
}
