import { randomUUID } from 'node:crypto';

// A page database in the Relate graph, in the spirit of a Notion database:
//   (:Workspace)-[:HAS_DATABASE]->(:Database {properties})-[:HAS_ROW]->(:Note {values})
// Each row is an ordinary note, so agents, context and gaps see it. A relation property is
// stored as (row)-[:RELATES_TO]->(note) edges, so Relate can traverse it like any other link.

export const PROPERTY_KINDS = ['text', 'select', 'date', 'checkbox', 'relation'];
const MAX_PROPERTIES = 20;
const MAX_OPTIONS = 30;
const MAX_RELATIONS = 20;
const RESERVED_IDS = new Set(['__proto__', 'constructor', 'prototype']);

function text(value, field, max, { required = true } = {}) {
  if (typeof value !== 'string') throw new TypeError(`${field} must be text`);
  const trimmed = value.trim();
  if (required && !trimmed) throw new TypeError(`${field} is required`);
  if (trimmed.length > max) throw new TypeError(`${field} is too long`);
  return trimmed;
}

function notFound(message) {
  return Object.assign(new Error(message), { status: 404 });
}

export function validateProperties(properties) {
  if (!Array.isArray(properties) || properties.length > MAX_PROPERTIES) throw new TypeError(`properties must be a list of at most ${MAX_PROPERTIES}`);
  const ids = new Set();
  return properties.map((property, index) => {
    if (!property || typeof property !== 'object') throw new TypeError(`properties[${index}] must be an object`);
    const id = text(property.id, 'property id', 40);
    // Ids become object keys in row values, so names that reach Object.prototype are refused.
    if (!/^[A-Za-z0-9_-]+$/.test(id) || ids.has(id) || RESERVED_IDS.has(id)) throw new TypeError(`property id ${JSON.stringify(id)} is invalid or repeated`);
    ids.add(id);
    if (!PROPERTY_KINDS.includes(property.kind)) throw new TypeError(`property kind must be one of ${PROPERTY_KINDS.join(', ')}`);
    const clean = { id, name: text(property.name, 'property name', 60), kind: property.kind };
    if (property.kind === 'select') {
      const options = property.options ?? [];
      if (!Array.isArray(options) || options.length > MAX_OPTIONS) throw new TypeError(`select options must be a list of at most ${MAX_OPTIONS}`);
      clean.options = [...new Set(options.map((option) => text(option, 'option', 60)))];
    }
    return clean;
  });
}

export function validateValue(property, value) {
  if (value === null || value === undefined || value === '') return null;
  switch (property.kind) {
    case 'checkbox':
      if (typeof value !== 'boolean') throw new TypeError(`${property.name} must be true or false`);
      return value;
    case 'date':
      if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new TypeError(`${property.name} must be a date (YYYY-MM-DD)`);
      return value;
    case 'select': {
      const option = text(value, property.name, 60);
      if (!property.options.includes(option)) throw new TypeError(`${property.name} has no option ${JSON.stringify(option)}`);
      return option;
    }
    case 'relation':
      if (!Array.isArray(value) || value.length > MAX_RELATIONS) throw new TypeError(`${property.name} must be a list of at most ${MAX_RELATIONS} notes`);
      return [...new Set(value.map((id) => text(id, property.name, 120)))];
    default:
      return text(value, property.name, 500, { required: false }) || null;
  }
}

function parseJson(value, fallback) {
  try { return value ? JSON.parse(value) : fallback; } catch { return fallback; }
}

export function defaultProperties(locale = 'en') {
  const ja = locale === 'ja';
  return [
    { id: 'status', name: ja ? 'ステータス' : 'Status', kind: 'select', options: ja ? ['未着手', '進行中', '完了'] : ['Not started', 'In progress', 'Done'] },
    { id: 'date', name: ja ? '日付' : 'Date', kind: 'date' },
    { id: 'related', name: ja ? '関連ノート' : 'Related notes', kind: 'relation' },
  ];
}

export function createDatabaseStore({ run, inTransaction, now, workspaceId }) {
  function readDatabase(databaseId) {
    const row = run('MATCH (d:Database {id: $id}) RETURN d.id AS id, d.title AS title, d.properties AS properties', { id: databaseId })[0];
    if (!row) throw notFound('The selected database is unavailable.');
    return { ...row, properties: parseJson(row.properties, []) };
  }

  function listDatabases() {
    const databases = run('MATCH (d:Database) RETURN d.id AS id, d.title AS title, d.properties AS properties, d.createdAt AS createdAt ORDER BY d.createdAt');
    const rows = run('MATCH (d:Database)-[:HAS_ROW]->(n:Note) RETURN d.id AS databaseId, n.id AS noteId, n.createdAt AS createdAt ORDER BY n.createdAt');
    return databases.map((database) => ({
      id: database.id,
      title: database.title,
      properties: parseJson(database.properties, []),
      rowIds: rows.filter((row) => row.databaseId === database.id).map((row) => row.noteId),
    }));
  }

  function createDatabase({ title, locale }) {
    const id = randomUUID();
    const properties = defaultProperties(locale);
    return inTransaction(() => {
      const row = run(`MATCH (workspace:Workspace {id: $workspaceId})
        CREATE (d:Database {id: $id, title: $title, properties: $properties, createdAt: $now, updatedAt: $now})
        CREATE (workspace)-[:HAS_DATABASE]->(d)
        RETURN d.id AS id`, { workspaceId, id, title: text(title, 'title', 160), properties: JSON.stringify(properties), now: now() })[0];
      if (!row) throw new Error('The workspace is unavailable.');
      return { ...readDatabase(id), rowIds: [] };
    });
  }

  function updateDatabase({ databaseId, title, properties }) {
    const current = readDatabase(text(databaseId, 'databaseId', 120));
    const nextTitle = title === undefined ? current.title : text(title, 'title', 160);
    const nextProperties = properties === undefined ? current.properties : validateProperties(properties);
    run('MATCH (d:Database {id: $id}) SET d.title = $title, d.properties = $properties, d.updatedAt = $now RETURN d.id AS id', {
      id: current.id, title: nextTitle, properties: JSON.stringify(nextProperties), now: now(),
    });
    return readDatabase(current.id);
  }

  function addRow({ databaseId, title, body = '' }) {
    const database = readDatabase(text(databaseId, 'databaseId', 120));
    const id = randomUUID();
    return inTransaction(() => run(`MATCH (workspace:Workspace {id: $workspaceId}), (d:Database {id: $databaseId})
      CREATE (note:Note {id: $id, title: $title, body: $body, values: '{}', createdAt: $now, updatedAt: $now})
      CREATE (workspace)-[:HAS_NOTE]->(note)
      CREATE (d)-[:HAS_ROW]->(note)
      RETURN note.id AS id, note.title AS title, note.body AS body`, {
      workspaceId, databaseId: database.id, id, title: text(title, 'title', 160), body: text(body, 'body', 6000, { required: false }), now: now(),
    })[0]);
  }

  /** Merge `values` into a row. Relation values become RELATES_TO edges to existing notes. */
  function updateRowValues({ databaseId, noteId, values }) {
    const database = readDatabase(text(databaseId, 'databaseId', 120));
    const cleanNoteId = text(noteId, 'noteId', 120);
    if (!values || typeof values !== 'object' || Array.isArray(values)) throw new TypeError('values must be an object');
    const row = run('MATCH (:Database {id: $databaseId})-[:HAS_ROW]->(n:Note {id: $noteId}) RETURN n.values AS values', { databaseId: database.id, noteId: cleanNoteId })[0];
    if (!row) throw notFound('The selected row is unavailable.');
    const byId = new Map(database.properties.map((property) => [property.id, property]));
    const next = parseJson(row.values, {});
    for (const [key, value] of Object.entries(values)) {
      const property = byId.get(key);
      if (!property) throw new TypeError(`Unknown property ${JSON.stringify(key)}`);
      const clean = validateValue(property, value);
      if (clean === null) delete next[key];
      else next[key] = clean;
    }
    return inTransaction(() => {
      const relationIds = [...new Set(database.properties.filter((property) => property.kind === 'relation').flatMap((property) => next[property.id] ?? []))]
        .filter((id) => id !== cleanNoteId);
      run('MATCH (:Note {id: $noteId})-[link:RELATES_TO]->() DELETE link', { noteId: cleanNoteId });
      const linked = relationIds.length ? run(`MATCH (row:Note {id: $noteId}) MATCH (target:Note) WHERE target.id IN $ids
        MERGE (row)-[:RELATES_TO]->(target) RETURN target.id AS id`, { noteId: cleanNoteId, ids: relationIds }).map((item) => item.id) : [];
      // Drop ids that are not notes, so stored values always match the graph.
      for (const property of database.properties) {
        if (property.kind === 'relation' && next[property.id]) {
          next[property.id] = next[property.id].filter((id) => linked.includes(id));
          if (!next[property.id].length) delete next[property.id];
        }
      }
      run('MATCH (n:Note {id: $noteId}) SET n.values = $values, n.updatedAt = $now RETURN n.id AS id', { noteId: cleanNoteId, values: JSON.stringify(next), now: now() });
      return { noteId: cleanNoteId, values: next };
    });
  }

  return { listDatabases, createDatabase, updateDatabase, addRow, updateRowValues };
}

export function parseRowValues(value) {
  return parseJson(value, {});
}
