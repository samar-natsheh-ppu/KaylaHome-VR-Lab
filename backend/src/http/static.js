import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The same server gives the browser the web pages, so there is no second server and no CORS setup.
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..');

export function staticFiles() {
  const router = express.Router();
  router.use('/vendor/three', express.static(path.join(root, 'frontend', 'node_modules', 'three')));
  router.use('/shared', express.static(path.join(root, 'shared')));
  router.use(express.static(path.join(root, 'frontend', 'public')));
  return router;
}
