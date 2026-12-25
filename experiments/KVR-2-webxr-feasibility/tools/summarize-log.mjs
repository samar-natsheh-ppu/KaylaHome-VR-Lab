// Reads logs/device-events.jsonl (sent by the page during a headset session) and prints the P-15 gates it supports.
// It only reads what the headset really reported; a gate with no event stays NOT OBSERVED.
import fs from 'node:fs';
const file = process.argv[2] || 'logs/device-events.jsonl';
if (!fs.existsSync(file)) { console.log('No log file:', file); process.exit(1); }
const ev = fs.readFileSync(file, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
const of = (t) => ev.filter((e) => e.type === t);
const diag = of('page_diagnostics').at(-1);
const handsConnected = new Set(of('input_connected').filter((e) => e.kind === 'hand').map((e) => e.hand));
const controllers = of('input_connected').filter((e) => e.kind === 'controller');
const selects = of('cube_selected');
const rotations = of('cube_rotated');
const row = (gate, ok, note = '') => console.log(`${ok ? 'OBSERVED    ' : 'NOT OBSERVED'}  ${gate}${note ? '  — ' + note : ''}`);

console.log(`Events: ${ev.length}  (${ev[0]?.at} → ${ev.at(-1)?.at})`);
console.log('Browser:', diag?.ua ?? 'unknown');
row('secure context (https)', diag?.secure === true);
row('immersive-vr supported by the browser', diag?.immersiveVr === true);
row('immersive VR session started', of('session_start').length > 0, of('session_start').at(-1)?.features ? 'features: ' + JSON.stringify(of('session_start').at(-1).features) : '');
row('tracked hands detected', handsConnected.size > 0, [...handsConnected].join(', '));
row('no controller connected', controllers.length === 0 && handsConnected.size > 0, controllers.length ? `${controllers.length} controller event(s)` : '');
row('cube selected by pinch', selects.length > 0, [...new Set(selects.map((e) => `${e.hand}/${e.source}`))].join(', '));
row('Rotate gave 15 degrees', rotations.some((e) => e.yaw === 15));
row('second Rotate gave 30 degrees', rotations.some((e) => e.yaw === 30), 'yaw sequence: ' + (rotations.map((e) => e.yaw).join(', ') || 'none'));
row('pinch at empty space did not select', of('pinch_no_target').length > 0, `${of('pinch_no_target').length} event(s)`);
row('Rotate with no selection refused', of('rotate_refused').length > 0);
const sources = [...new Set([...selects, ...rotations].map((e) => e.source))];
console.log('Pinch reached the app through:', sources.join(', ') || 'n/a', '(system-select = the headset\'s own pinch event; joint-pinch-fallback = finger positions)');
console.log('\nThis summary is evidence only if the log came from the real headset session.');
