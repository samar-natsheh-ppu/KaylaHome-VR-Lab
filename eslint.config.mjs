// Lint rules for CI: ESLint's recommended set (real mistakes), no style rules, so that no file has to be
// reformatted. The layout of the files is checked by scripts/check-format.mjs.
import js from '@eslint/js';
import globals from 'globals';

export default [
  // experiments/ is the separate KVR-2 trial with its own package; it is not part of the application.
  { ignores: ['**/node_modules/**', 'experiments/**'] },
  js.configs.recommended,
  {
    files: ['**/*.js', '**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module' },
    rules: {
      // Express tells an error handler apart by its four parameters, also when the last one is not used.
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'preserve-caught-error': 'off', // the new messages already quote the original one
    },
  },
  { files: ['backend/**', 'scripts/**', 'tests/**', 'frontend/server.js', 'frontend/test/**', 'eslint.config.mjs'],
    languageOptions: { globals: globals.node } },
  // Browser code. The tests also contain browser code (fake documents, functions run inside the page).
  { files: ['frontend/public/**', 'frontend/test/**', 'tests/e2e/**'], languageOptions: { globals: globals.browser } },
];
