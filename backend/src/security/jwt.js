import jwt from 'jsonwebtoken';

// Sign-in tokens (JSON Web Tokens) are made and checked by the jsonwebtoken library, with HS256 only.
// The payload is readable by anyone, so it holds no secrets; the signature proves that this server made
// it and that nobody changed it.
const now = () => Math.floor(Date.now() / 1000);

export function createToken(claims, secret, ttlSeconds, time = now()) {
  return jwt.sign({ ...claims, iat: time, exp: time + ttlSeconds }, secret, { algorithm: 'HS256' });
}

// Returns the payload, or null if the token is malformed, changed, expired or has no expiry.
export function verifyToken(token, secret, time = now()) {
  try {
    const data = jwt.verify(token, secret, { algorithms: ['HS256'], clockTimestamp: time });
    return typeof data?.exp === 'number' ? data : null;
  } catch {
    return null;
  }
}
