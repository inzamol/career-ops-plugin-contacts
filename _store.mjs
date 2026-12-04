// @ts-check
// Local-first contact & referral CRM helpers backed by core's 9-column data/contacts.tsv:
//   # name	company	type	title	phone	email	linkedin	tracker	notes
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const HEADER_COMMENT = '# name\tcompany\ttype\ttitle\tphone\temail\tlinkedin\ttracker\tnotes';
export const VALID_TYPES = [
  'recruiter',
  'hiring-manager',
  'peer',
  'interviewer',
  'internal-referral',
  'other',
];
const VALID_TYPE_SET = new Set(VALID_TYPES);

/** Reversible spreadsheet-formula escaping matching core's lib/tsv-formula-escape.mjs. */
export function escapeFormulaCell(value) {
  const cell = String(value ?? '');
  return /^'*[=+\-@]/.test(cell) ? `'${cell}` : cell;
}

/** Reversible formula unescaping matching core's lib/tsv-formula-escape.mjs. */
export function unescapeFormulaCell(value) {
  const cell = String(value ?? '');
  if (!cell.startsWith("'")) return cell;
  return cell.replace(/^'(?='*[=+\-@])/, '');
}

/** Strip tabs and newlines and escape formula prefixes so TSV cells stay valid. */
export function sanitizeCell(value, fallback = '') {
  if (typeof value !== 'string' && typeof value !== 'number') return escapeFormulaCell(fallback);
  const cleaned = String(value).replace(/[\t\r\n]+/g, ' ').trim();
  return escapeFormulaCell(cleaned || fallback);
}

/** Resolve the user data root honoring CAREER_OPS_ROOT, CAREER_OPS_DATA_DIR, or .career-ops-data. */
export function resolveContactsRoot(codeRoot, env = process.env) {
  const fromEnv = env.CAREER_OPS_ROOT || env.CAREER_OPS_DATA_DIR;
  if (fromEnv && String(fromEnv).trim()) {
    return path.resolve(codeRoot, String(fromEnv).trim());
  }
  try {
    const marker = fs.readFileSync(path.join(codeRoot, '.career-ops-data'), 'utf8').trim();
    if (marker) return path.resolve(codeRoot, marker);
  } catch {
    // no marker
  }
  return codeRoot;
}

function realDir(directory) {
  try {
    return fs.realpathSync.native(directory);
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      const parent = path.dirname(directory);
      const name = path.basename(directory);
      if (parent === directory || name === '..') throw err;
      return path.join(realDir(parent), name);
    }
    throw err;
  }
}

export function resolveWriteTarget(file) {
  let target = file;
  for (let hops = 0; hops < 40; hops++) {
    const parent = realDir(path.dirname(target));
    target = path.join(parent, path.basename(target));
    let stat;
    try {
      stat = fs.lstatSync(target);
    } catch (err) {
      if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') return target;
      throw err;
    }
    if (!stat.isSymbolicLink()) return target;
    const link = fs.readlinkSync(target);
    target = path.isAbsolute(link) ? link : `${parent}${path.sep}${link}`;
  }
  throw new Error(`${file}: too many levels of symbolic links`);
}

export function atomicWrite(file, content) {
  const target = resolveWriteTarget(file);
  const dir = path.dirname(target);
  fs.mkdirSync(dir, { recursive: true });
  const tmp = path.join(dir, `.${path.basename(target)}.${process.pid}.${Date.now()}.${randomUUID()}.tmp`);
  try {
    fs.writeFileSync(tmp, content, 'utf8');
    fs.renameSync(tmp, target);
  } catch (err) {
    try {
      fs.rmSync(tmp, { force: true });
    } catch {
      // keep original error
    }
    throw err;
  }
}

export function contactsFilePath(root) {
  return path.join(root, 'data', 'contacts.tsv');
}

function normalizeIdentityPart(value) {
  return String(value ?? '').normalize('NFC').replace(/\s+/g, ' ').trim().toLowerCase();
}

function identityKey(name, company) {
  return `${normalizeIdentityPart(name)}\0${normalizeIdentityPart(company)}`;
}

function parseRowCells(rawLine) {
  const line = rawLine.replace(/\r$/, '');
  const cells = line.split('\t').map((c) => unescapeFormulaCell(c.trim()));
  if (cells.length < 2) return null;
  const [name, company, rawType = '', title = '', phone = '', email = '', linkedin = '', tracker = '-'] = cells;
  if (!name || !company) return null;
  const notes = cells.slice(8).join(' ');
  const type = VALID_TYPE_SET.has(rawType) ? rawType : 'other';
  return {
    name,
    company,
    type,
    rawType,
    title,
    phone,
    email,
    linkedin,
    tracker: tracker || '-',
    notes,
  };
}

function formatContactRow(c) {
  const type = c.type ? (VALID_TYPE_SET.has(c.type) ? c.type : 'other') : 'other';
  return [
    sanitizeCell(c.name),
    sanitizeCell(c.company),
    sanitizeCell(type),
    sanitizeCell(c.title),
    sanitizeCell(c.phone),
    sanitizeCell(c.email),
    sanitizeCell(c.linkedin),
    sanitizeCell(c.tracker || '-'),
    sanitizeCell(c.notes),
  ].join('\t');
}

function readRawLines(root) {
  const file = contactsFilePath(root);
  try {
    const raw = fs.readFileSync(file, 'utf8');
    const lines = raw.split(/\r?\n/);
    if (lines.at(-1) === '') lines.pop();
    return lines;
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') return null;
    throw err;
  }
}

export function readContacts(root) {
  const lines = readRawLines(root);
  if (!lines) return [];
  const contacts = [];
  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const row = parseRowCells(rawLine);
    if (!row) continue;
    contacts.push({
      id: `c-${contacts.length + 1}`,
      name: row.name,
      company: row.company,
      type: row.type,
      title: row.title,
      phone: row.phone,
      email: row.email,
      linkedin: row.linkedin,
      tracker: row.tracker,
      notes: row.notes,
    });
  }
  return contacts;
}

export function countConnections(root) {
  const csv = path.join(root, 'data', 'Connections.csv');
  try {
    const lines = fs.readFileSync(csv, 'utf8').split(/\r?\n/).filter((l) => l.trim().length > 0);
    return { hasConnectionsFile: true, connectionsCount: Math.max(0, lines.length - 1) };
  } catch (err) {
    if (err && typeof err === 'object' && 'code' in err && err.code === 'ENOENT') {
      return { hasConnectionsFile: false, connectionsCount: 0 };
    }
    throw err;
  }
}

export function addContact(root, input) {
  const name = String(input?.name ?? '').replace(/[\t\r\n]+/g, ' ').trim();
  const company = String(input?.company ?? '').replace(/[\t\r\n]+/g, ' ').trim();
  if (!name || !company) {
    throw new Error('Contact name and company are required.');
  }

  const rawType = typeof input?.type === 'string' && input.type.trim() ? input.type.trim().toLowerCase() : '';
  if (rawType && !VALID_TYPE_SET.has(rawType)) {
    throw new Error(`Invalid type "${rawType}". Expected one of: ${VALID_TYPES.join(', ')}`);
  }

  const lines = readRawLines(root) ?? [HEADER_COMMENT];
  if (lines.length === 0) lines.push(HEADER_COMMENT);

  const targetKey = identityKey(name, company);
  let existingIndex = -1;
  let existingRow = null;
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const parsed = parseRowCells(lines[i]);
    if (!parsed) continue;
    if (identityKey(parsed.name, parsed.company) === targetKey) {
      existingIndex = i;
      existingRow = parsed;
    }
  }

  const merged = {
    name,
    company,
    type: rawType || existingRow?.type || 'other',
    title:
      (typeof input?.title === 'string' && input.title.trim() ? input.title : '') ||
      (typeof input?.role === 'string' && input.role.trim() ? input.role : '') ||
      existingRow?.title ||
      '',
    phone: (typeof input?.phone === 'string' && input.phone.trim() ? input.phone : '') || existingRow?.phone || '',
    email: (typeof input?.email === 'string' && input.email.trim() ? input.email : '') || existingRow?.email || '',
    linkedin:
      (typeof input?.linkedin === 'string' && input.linkedin.trim() ? input.linkedin : '') ||
      existingRow?.linkedin ||
      '',
    tracker:
      (typeof input?.tracker === 'string' && input.tracker.trim() ? input.tracker : '') ||
      existingRow?.tracker ||
      '-',
    notes: (typeof input?.notes === 'string' && input.notes.trim() ? input.notes : '') || existingRow?.notes || '',
  };

  const formatted = formatContactRow(merged);
  if (existingIndex >= 0) {
    lines[existingIndex] = formatted;
  } else {
    lines.push(formatted);
  }

  atomicWrite(contactsFilePath(root), `${lines.join('\n')}\n`);
  const saved = readContacts(root);
  return saved.find((c) => identityKey(c.name, c.company) === targetKey) ?? { id: `c-${saved.length}`, ...merged };
}

function findDataLineIndices(lines) {
  const indices = [];
  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    if (!parseRowCells(lines[i])) continue;
    indices.push(i);
  }
  return indices;
}

function parseIdIndex(id) {
  const num = Number.parseInt(String(id ?? '').replace(/^c-/i, ''), 10);
  if (!Number.isInteger(num) || num < 1) {
    throw new Error(`Invalid contact id: ${id}`);
  }
  return num - 1;
}

export function updateContact(root, id, patch) {
  const lines = readRawLines(root);
  if (!lines) throw new Error(`Contact not found: ${id}`);

  const dataLineIndices = findDataLineIndices(lines);
  const idx = parseIdIndex(id);
  if (idx >= dataLineIndices.length) throw new Error(`Contact not found: ${id}`);

  const lineIdx = dataLineIndices[idx];
  const existing = parseRowCells(lines[lineIdx]);
  if (!existing) throw new Error(`Contact not found: ${id}`);

  if (patch?.type !== undefined && String(patch.type).trim()) {
    const cleanType = String(patch.type).trim().toLowerCase();
    if (!VALID_TYPE_SET.has(cleanType)) {
      throw new Error(`Invalid type "${patch.type}". Expected one of: ${VALID_TYPES.join(', ')}`);
    }
    existing.type = cleanType;
  }

  const nextTitle = patch?.title !== undefined ? patch.title : patch?.role;
  if (nextTitle !== undefined) existing.title = String(nextTitle);
  if (patch?.phone !== undefined) existing.phone = String(patch.phone);
  if (patch?.email !== undefined) existing.email = String(patch.email);
  if (patch?.linkedin !== undefined) existing.linkedin = String(patch.linkedin);
  if (patch?.tracker !== undefined) existing.tracker = String(patch.tracker).trim() || '-';
  if (patch?.notes !== undefined) existing.notes = String(patch.notes);

  lines[lineIdx] = formatContactRow(existing);
  atomicWrite(contactsFilePath(root), `${lines.join('\n')}\n`);
  return { id: `c-${idx + 1}`, ...existing };
}

export function removeContact(root, id) {
  const lines = readRawLines(root);
  if (!lines) throw new Error(`Contact not found: ${id}`);

  const dataLineIndices = findDataLineIndices(lines);
  const idx = parseIdIndex(id);
  if (idx >= dataLineIndices.length) throw new Error(`Contact not found: ${id}`);

  const lineIdx = dataLineIndices[idx];
  const removed = parseRowCells(lines[lineIdx]);
  lines.splice(lineIdx, 1);
  atomicWrite(contactsFilePath(root), `${lines.join('\n')}\n`);
  return { id: `c-${idx + 1}`, ...removed };
}

export function draftOutreach(contact, roleOverride = '') {
  const firstName = (contact?.name || 'there').split(/\s+/)[0] || 'there';
  const company = contact?.company || 'your team';
  const role = roleOverride || contact?.title || '';
  const roleClause = role ? ` regarding the ${role} role` : '';

  let closing = `If you have a moment for a quick question about the team's priorities, I'd really appreciate it.\n`;
  if (contact?.type === 'internal-referral' || contact?.type === 'interviewer') {
    closing = `Since we've spoken before, I'd love to reconnect briefly and ask whether an internal referral would make sense.\n`;
  } else if (contact?.type === 'peer') {
    closing = `I'd appreciate hearing what the team is focused on right now before I apply.\n`;
  }

  const message =
    `Hi ${firstName},\n\n` +
    `I noticed your work${contact?.title ? ` as ${contact.title}` : ''} at ${company} and wanted to reach out${roleClause}.\n\n` +
    closing;

  return {
    contactId: contact?.id ?? '',
    to: contact?.name ?? '',
    company,
    humanReviewRequired: true,
    draft: message,
  };
}
