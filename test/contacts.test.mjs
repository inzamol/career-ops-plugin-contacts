import assert from 'node:assert';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as store from '../_store.mjs';
import plugin from '../index.mjs';

const PLUGIN_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

async function withTempRoot(fn) {
  const root = mkdtempSync(path.join(tmpdir(), 'co-plugin-contacts-'));
  mkdirSync(path.join(root, 'data'), { recursive: true });
  try {
    return await fn(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

const manifest = JSON.parse(readFileSync(path.join(PLUGIN_DIR, 'manifest.json'), 'utf8'));
assert.equal(manifest.id, 'contacts');
assert.equal(manifest.apiVersion, 1);
assert.equal(manifest.humanInTheLoop, true);
assert.deepEqual(manifest.hooks, ['ingest', 'export']);
assert.deepEqual(manifest.requiredEnv, []);
assert.deepEqual(manifest.allowedHosts, []);

await withTempRoot(async (root) => {
  const corePhonebookPath = path.join(root, 'data', 'contacts.tsv');
  const corePhonebookContent =
    '# name\tcompany\ttype\ttitle\tphone\temail\tlinkedin\ttracker#\tnotes\n' +
    'Core Contact\tCoreCo\trecruiter\tSourcer\t+15550100\tcore@core.co\thttps://linkedin.com/in/core\t42\tKeep untouched\n';
  writeFileSync(corePhonebookPath, corePhonebookContent, 'utf8');

  const added = store.addContact(root, {
    name: 'Jane\tDoe',
    company: 'Acme\nCorp',
    role: 'Recruiter',
    notes: 'Met at\rconference',
  });
  assert.equal(store.contactsFilePath(root), path.join(root, 'data', 'contacts-crm.tsv'));
  assert.equal(readFileSync(corePhonebookPath, 'utf8'), corePhonebookContent);
  assert.equal(added.status, 'identified');
  assert.equal(added.name, 'Jane Doe');
  assert.equal(added.company, 'Acme Corp');

  assert.throws(
    () => store.addContact(root, { name: 'Bad', company: 'Acme', status: 'pending' }),
    /Invalid status/,
  );

  const updated = store.updateContactStatus(root, added.id, 'referral');
  assert.equal(updated.status, 'referral');

  const contacts = store.readContacts(root);
  assert.equal(contacts.length, 1);
  assert.equal(contacts[0].status, 'referral');

  const draft = store.draftOutreach(contacts[0], 'Staff Engineer');
  assert.equal(draft.humanReviewRequired, true);
  assert.match(draft.draft, /Hi Jane,/);
  assert.match(draft.draft, /regarding the Staff Engineer role/);

  const removed = store.removeContact(root, added.id);
  assert.equal(removed.name, 'Jane Doe');
  assert.equal(store.readContacts(root).length, 0);
});

await withTempRoot(async (root) => {
  store.addContact(root, { name: 'Alex Lee', company: 'Stripe', role: 'EM', status: 'contacted' });
  writeFileSync(path.join(root, 'data', 'Connections.csv'), 'First Name,Last Name\nAlex,Lee\nPat,Kim\n', 'utf8');

  const logs = [];
  const ctx = { dataRoot: root, dryRun: true, log: (m) => logs.push(m) };

  const jobs = await plugin.ingest(ctx);
  assert.deepEqual(jobs, []);
  assert.match(logs[0], /1 saved contact\(s\).*2 LinkedIn Connections\.csv row\(s\)/);

  const exported = await plugin.export(
    {
      applications: [
        { num: '1', company: 'Stripe', role: 'Backend Engineer', status: 'Applied' },
        { num: '2', company: 'Other Co', role: 'Infra Engineer', status: 'Evaluated' },
      ],
    },
    ctx,
  );
  assert.equal(exported.pushed, 1);
  assert.equal(exported.matches[0].company, 'Stripe');
  assert.equal(exported.matches[0].contacts[0].name, 'Alex Lee');
});

console.log('✓ contacts tests ok');
