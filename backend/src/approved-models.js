import { readFileSync } from 'node:fs';

// The same list the 3D client uses, so the catalog and the models can never disagree (BR-05).
const file = new URL('../../shared/approved-models.json', import.meta.url);
export const approvedModels = new Map(JSON.parse(readFileSync(file, 'utf8')).models.map((m) => [m.modelKey, m]));
