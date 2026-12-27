// Continuous deployment to Render: call the service's deploy hook for this commit, then wait until the public
// HTTPS address serves exactly this commit and its health check reports the database. Without that proof the
// job fails. Environment: DEPLOY_HOOK_URL (secret), PUBLIC_URL, GITHUB_SHA. The hook URL is never printed.
import fs from 'node:fs';

const { DEPLOY_HOOK_URL, PUBLIC_URL, GITHUB_SHA: sha } = process.env;
const timeoutMs = Number(process.env.DEPLOY_TIMEOUT_SECONDS || 1200) * 1000;
const pollMs = Number(process.env.DEPLOY_POLL_SECONDS || 15) * 1000;

function fail(message) {
  console.error(`::error title=DEPLOYMENT NOT VERIFIED::${message}`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `DEPLOYMENT NOT VERIFIED: ${message}\n`);
  process.exit(1);
}
function httpsUrl(value, name) {
  let url;
  try { url = new URL(value); } catch { fail(`${name} is missing or is not a URL`); }
  if (url.protocol !== 'https:') fail(`${name} must start with https://`);
  return url;
}

const hook = httpsUrl(DEPLOY_HOOK_URL, 'DEPLOY_HOOK_URL');
const site = httpsUrl(PUBLIC_URL, 'PUBLIC_URL').origin;
if (!/^[0-9a-f]{40}$/.test(sha ?? '')) fail('GITHUB_SHA is missing');
hook.searchParams.set('ref', sha); // Render builds exactly the commit that passed the checks

// redirect "error": an answer from another address proves nothing about this one.
const get = (url, options = {}) => fetch(url, { redirect: 'error', signal: AbortSignal.timeout(30000), ...options });

let answer;
try {
  answer = await get(hook, { method: 'POST' });
} catch (err) {
  fail(`the deploy hook could not be reached (${err.cause?.code ?? err.name})`);
}
if (!answer.ok) fail(`the deploy hook answered HTTP ${answer.status}`);
console.log(`Deploy requested for commit ${sha}. Waiting for ${site} to serve it...`);

const end = Date.now() + timeoutMs;
let last = 'no answer yet';
while (Date.now() < end) {
  try {
    const version = await get(`${site}/version.txt`, { cache: 'no-store' });
    const live = version.ok ? (await version.text()).trim() : `HTTP ${version.status}`;
    if (live === sha) {
      const health = await get(`${site}/api/health`);
      const body = await health.json();
      if (health.ok && body.database === 'up') {
        const done = `Deployed and verified: ${site} serves commit ${sha} over HTTPS, health ok, database up.`;
        console.log(done);
        if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${done}\n`);
        process.exit(0);
      }
      last = `commit is live but health answered HTTP ${health.status}`;
    } else {
      last = `live version is "${live.slice(0, 40)}"`;
    }
  } catch (err) {
    last = `not reachable (${err.cause?.code ?? err.name})`;
  }
  console.log(`  still waiting: ${last}`);
  await new Promise((resolve) => setTimeout(resolve, pollMs));
}
fail(`after ${timeoutMs / 1000} s commit ${sha} is not verified at ${site} (${last}). Check the deploy in the Render dashboard.`);
