// Settings come from the environment (a private .env file or the hosting provider), never from the code.

// Values copied from .env.example, or typed by hand as a stand-in, are public knowledge and are refused.
const PLACEHOLDER = /replace|change|choose|example|placeholder|your[-_ ]|secret[-_ ]?here/i;

export function loadConfig(env = process.env) {
  const jwtSecret = env.JWT_SECRET ?? '';
  if (jwtSecret.length < 32 || PLACEHOLDER.test(jwtSecret) || new Set(jwtSecret).size < 8) {
    throw new Error('JWT_SECRET must be set to at least 32 random characters (not the example value)');
  }
  const { ADMIN_EMAIL: email, ADMIN_PASSWORD: password } = env;
  if (password && PLACEHOLDER.test(password)) throw new Error('ADMIN_PASSWORD still has the example value; choose your own');
  if (env.DATABASE_URL?.includes('choose-a-long-random-password')) {
    throw new Error('the database password still has the example value; choose your own');
  }
  const ttl = Number(env.TOKEN_TTL_SECONDS || 1800);
  if (!Number.isInteger(ttl) || ttl <= 0) throw new Error('TOKEN_TTL_SECONDS must be a positive whole number');
  return {
    jwtSecret,
    tokenTtlSeconds: ttl,
    admin: email && password ? { email, password } : null,
    // Number of reverse proxies in front of the server (a tunnel or a host). 0 when the browser connects directly.
    trustProxy: Number(env.TRUST_PROXY) || 0,
  };
}
