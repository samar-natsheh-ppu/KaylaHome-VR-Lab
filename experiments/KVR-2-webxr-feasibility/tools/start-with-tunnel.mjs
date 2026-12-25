// Starts the trial server and a temporary Cloudflare quick tunnel, then prints the HTTPS address for the headset.
// Ctrl+C stops both; the address stops working immediately.
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PORT = process.env.PORT || '8443';
const token = crypto.randomBytes(6).toString('hex');

const server = spawn(process.execPath, ['server.js'], { cwd: root, env: { ...process.env, PORT, P15_TOKEN: token }, stdio: 'inherit' });
const tunnel = spawn(path.join(root, 'tools', 'cloudflared.exe'),
  ['tunnel', '--url', `http://127.0.0.1:${PORT}`, '--no-autoupdate'], { stdio: ['ignore', 'pipe', 'pipe'] });

let announced = false;
const onOutput = (chunk) => {
  const match = String(chunk).match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com/);
  if (match && !announced) {
    announced = true;
    console.log('\n=====================================================');
    console.log(' Open this address in the Quest browser:');
    console.log(`   ${match[0]}/?t=${token}`);
    console.log(' (the address changes every run; Ctrl+C stops it)');
    console.log('=====================================================\n');
  }
};
tunnel.stdout.on('data', onOutput);
tunnel.stderr.on('data', onOutput);

function stop() { tunnel.kill(); server.kill(); process.exit(0); }
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
tunnel.on('exit', (code) => { console.log(`tunnel stopped (${code})`); server.kill(); process.exit(code ?? 0); });
