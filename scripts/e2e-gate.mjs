// Runs the system test and judges its summary line. tests/e2e/app.e2e.mjs itself exits with 0 when
// scenarios are BLOCKED (not run); in CI and before a deployment that must not look like a pass.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';

const test = fileURLToPath(new URL('../tests/e2e/app.e2e.mjs', import.meta.url));
const child = spawn(process.execPath, [test], { stdio: ['inherit', 'pipe', 'inherit'] });
let output = '';
child.stdout.on('data', (chunk) => { process.stdout.write(chunk); output += chunk; });
child.on('close', (code) => {
  const summary = output.match(/^(\d+) passed, (\d+) failed, (\d+) blocked\s*$/m);
  const [passed, failed, blocked] = summary ? summary.slice(1).map(Number) : [0, 0, 0];
  const reasons = [];
  if (code !== 0) reasons.push(`the test process ended with code ${code}`);
  if (!summary) reasons.push('no summary line was printed, so the run did not finish');
  else {
    if (!passed) reasons.push('no scenario passed');
    if (failed) reasons.push(`${failed} scenario(s) failed`);
    if (blocked) reasons.push(`${blocked} scenario(s) are BLOCKED (not run); a blocked scenario is not a pass`);
  }
  const verdict = reasons.length ? `System tests NOT passed: ${reasons.join('; ')}.` : `System tests passed: ${passed}, none failed or blocked.`;
  console.log(`\n${verdict}`);
  if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${verdict}\n`);
  process.exitCode = reasons.length ? 1 : 0;
});
