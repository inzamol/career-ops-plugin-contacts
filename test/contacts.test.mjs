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
  // Seed an existing 9-column core phonebook row (including phone and tracker#)
  const contactsPath = store.contactsFilePath(root);
  const existingCoreLine =
    'Core Contact\tCoreCo\trecruiter\tSourcer\t+15550100\tcore@core.co\thttps://linkedin.com/in/core\t42\tKeep untouched';
  writeFileSync(contactsPath, `${store.HEADER_COMMENT}\n${existingCoreLine}\n`, 'utf8');

  const added = store.addContact(root, {
    name: 'Jane\tDoe',
    company: 'Acme\nCorp',
    type: 'recruiter',
    title: 'Senior Recruiter',
    phone: '+15550199',
    email: 'jane@acme.co',
    tracker: '7',
    notes: 'Met at\rconference',
  });
  assert.equal(added.type, 'recruiter');
  assert.equal(added.name, 'Jane Doe');
  assert.equal(added.company, 'Acme Corp');
  assert.equal(added.phone, '+15550199');
  assert.equal(added.tracker, '7');

  assert.throws(
    () => store.addContact(root, { name: 'Bad', company: 'Acme', type: 'invalid-type' }),
    /Invalid type/,
  );

  // Upserting same person preserves phone & tracker when omitted
  const merged = store.addContact(root, {
    name: 'Jane Doe',
    company: 'Acme Corp',
    notes: 'Followed up',
  });
  assert.equal(merged.phone, '+15550199');
  assert.equal(merged.tracker, '7');

  const updated = store.updateContact(root, added.id, { type: 'internal-referral' });
  assert.equal(updated.type, 'internal-referral');
  assert.equal(updated.phone, '+15550199');
  assert.equal(updated.tracker, '7');

  // Verify the untouched core row kept all 9 columns verbatim and header stayed a # comment
  const rawAfterUpdate = readFileSync(contactsPath, 'utf8');
  assert(rawAfterUpdate.startsWith(store.HEADER_COMMENT + '\n'));
  assert(rawAfterUpdate.includes(existingCoreLine));

  const contacts = store.readContacts(root);
  assert.equal(contacts.length, 2);
  assert.equal(contacts[1].type, 'internal-referral');

  const draft = store.draftOutreach(contacts[1], 'Staff Engineer');
  assert.equal(draft.humanReviewRequired, true);
  assert.match(draft.draft, /Hi Jane,/);
  assert.match(draft.draft, /internal referral/);

  const removed = store.removeContact(root, added.id);
  assert.equal(removed.name, 'Jane Doe');
  assert.equal(store.readContacts(root).length, 1);
  assert.equal(readFileSync(contactsPath, 'utf8'), `${store.HEADER_COMMENT}\n${existingCoreLine}\n`);
});

await withTempRoot(async (root) => {
  store.addContact(root, { name: 'Alex Lee', company: 'Stripe', type: 'hiring-manager', title: 'EM', tracker: '12' });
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
  assert.equal(exported.matches[0].contacts[0].tracker, '12');
});

console.log('✓ contacts tests ok');
