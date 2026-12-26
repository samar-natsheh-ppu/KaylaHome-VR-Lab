import { mountAccount } from './auth-ui.js';
import { mountCatalog } from './catalog-ui.js';
import { createRegistry } from './models.js';

// Sign-in comes first, so it never waits for (or fails with) the catalog's model list.
mountAccount(document.getElementById('account'));

const { models } = await (await fetch('/shared/approved-models.json')).json();
mountCatalog(document.getElementById('catalog'), { registry: createRegistry(models) });
