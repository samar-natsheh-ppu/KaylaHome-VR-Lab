// Syntax and layout check of every file tracked by Git. It only reports; it never rewrites a file.
// Syntax: "node --check" for JavaScript, JSON.parse for JSON.
// Layout: LF line ends in the repository, spaces (no tabs) for indentation, no trailing spaces, a final newline.
// Git on Windows may write CRLF into your working copy, so line ends are judged by what Git stores.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const tracked = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const checked = /(\.(js|mjs|json|css|html|sql|yml|yaml)|(^|\/)Dockerfile)$/;
const problems = [];
for (const line of execFileSync('git', ['ls-files', '--eol'], { encoding: 'utf8' }).split('\n')) {
  const [info, file] = line.split('\t');
  if (file && checked.test(file) && /^i\/(crlf|mixed)/.test(info)) problems.push(`${file}: is stored with CRLF line ends`);
}
let count = 0;

for (const file of tracked) {
  if (!checked.test(file) || !fs.existsSync(file)) continue;
  count += 1;
  const text = fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n');
  const report = (what) => problems.push(`${file}: ${what}`);
  if (text.startsWith('\uFEFF')) report('starts with a byte-order mark');
  if (text && !text.endsWith('\n')) report('has no newline at the end');
  if (path.basename(file) !== 'package-lock.json') {
    text.split('\n').forEach((line, i) => {
      if (/^ *\t/.test(line)) report(`line ${i + 1} is indented with a tab`);
      if (/[ \t]+$/.test(line)) report(`line ${i + 1} has trailing spaces`);
    });
  }
  try {
    if (/\.m?js$/.test(file)) execFileSync(process.execPath, ['--check', file], { stdio: 'pipe' });
    if (file.endsWith('.json')) JSON.parse(text);
  } catch (err) {
    report(`syntax error: ${String(err.stderr || err.message).trim().split('\n').slice(0, 5).join(' | ')}`);
  }
}

for (const problem of problems) console.error(problem);
console.log(`${count} files checked, ${problems.length} problem(s)`);
process.exitCode = problems.length || !count ? 1 : 0;
