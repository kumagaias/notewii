import { randomUUID } from 'node:crypto';
import { validateProperties, validateValue } from './database-store.mjs';
import { assertProposalBudget } from './page-proposals.mjs';

// An agent's proposed change to a page database: create one, add columns, add rows or fill in
// row values. Like a note proposal it is stored as a pending (:Proposal {kind: 'database'}) and
// only the app applies it, after approval (or automatically when auto-apply is on).

const MAX_ROWS = 100;

function text(value, field, max, { required = true } = {}) {
  if (value === undefined && !required) return undefined;
  if (typeof value !== 'string') throw new TypeError(`${field} must be text`);
  const trimmed = value.trim();
  if (required && !trimmed) throw new TypeError(`${field} is required`);
  if (trimmed.length > max) throw new TypeError(`${field} is too long`);
  return trimmed;
}

function list(value, field) {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > MAX_ROWS) throw new TypeError(`${field} must be a list of at most ${MAX_ROWS}`);
  return value;
}

function cleanValues(values, properties, field) {
  if (values === undefined) return {};
  if (!values || typeof values !== 'object' || Array.isArray(values)) throw new TypeError(`${field} must be an object`);
  const byId = new Map(properties.map((property) => [property.id, property]));
  const clean = {};
  for (const [key, value] of Object.entries(values)) {
    const property = byId.get(key);
    if (!property) throw new TypeError(`${field}: unknown property ${JSON.stringify(key)}`);
    const next = validateValue(property, value);
    if (next !== null) clean[key] = next;
  }
  return clean;
}

/**
 * Check a proposed change against the current database and return it in normal form.
 * `readDatabase(id)` returns {id, title, properties, rowIds} or throws when it is missing.
 */
export function validateDatabaseChange(change, readDatabase) {
  if (!change || typeof change !== 'object') throw new TypeError('change must be an object');
  const creating = change.newDatabase !== undefined;
  if (creating === (change.databaseId !== undefined)) throw new TypeError('Give either newDatabase or databaseId.');
  let properties;
  let rowIds = [];
  const clean = {};
  if (creating) {
    clean.newDatabase = {
      title: text(change.newDatabase?.title, 'newDatabase.title', 160),
      properties: validateProperties(change.newDatabase?.properties ?? []),
    };
    properties = clean.newDatabase.properties;
  } else {
    const database = readDatabase(text(change.databaseId, 'databaseId', 120));
    clean.databaseId = database.id;
    clean.addProperties = validateProperties(list(change.addProperties, 'addProperties'));
    properties = validateProperties([...database.properties, ...clean.addProperties]);
    rowIds = database.rowIds;
  }
  clean.addRows = list(change.addRows, 'addRows').map((row, index) => ({
    title: text(row?.title, `addRows[${index}].title`, 160),
    body: text(row?.body ?? '', `addRows[${index}].body`, 6000, { required: false }) ?? '',
    values: cleanValues(row?.values, properties, `addRows[${index}].values`),
  }));
  clean.updateRows = list(change.updateRows, 'updateRows').map((row, index) => {
    const noteId = text(row?.noteId, `updateRows[${index}].noteId`, 120);
    if (!rowIds.includes(noteId)) throw new TypeError(`updateRows[${index}]: ${noteId} is not a row of this database`);
    return { noteId, values: cleanValues(row?.values, properties, `updateRows[${index}].values`) };
  });
  const empty = !creating && !clean.addProperties.length && !clean.addRows.length && !clean.updateRows.length;
  if (empty) throw new TypeError('The change is empty.');
  return clean;
}

export function createDatabaseProposals({ run, inTransaction, now, agentId, databases, boardOf }) {
  function readDatabase(databaseId) {
    const database = databases.listDatabases().find((item) => item.id === databaseId);
    if (!database) throw Object.assign(new Error('The selected database is unavailable.'), { status: 404 });
    return database;
  }

  /** The claimed task and the page it was sent from: {status, pageType, pageId}. */
  function claimedTask(taskId) {
    const task = run(`MATCH (task:Task {id: $taskId}) OPTIONAL MATCH (task)-[:NEEDS_CONTEXT]->(page)
      RETURN task.status AS status, labels(page)[0] AS pageType, page.id AS pageId`, { taskId })[0];
    if (!task) throw new Error('The task is unavailable.');
    if (!['in_progress', 'waiting_approval'].includes(task.status)) {
      throw Object.assign(new Error('Claim this task with get_next_task before proposing a change.'), { status: 409 });
    }
    return task;
  }

  // A task may change only the page the person sent it from. From a database page that is that
  // database; from a note it can create a new database but not change an existing one, except the board of
  // the workspace page it was sent from. So text
  // planted in some other page cannot steer the agent into editing a database nobody opened.
  function checkScope(task, clean) {
    if (clean.databaseId && !(task.pageType === 'Database' && task.pageId === clean.databaseId) && boardOf(task.pageId) !== clean.databaseId) {
      throw Object.assign(new Error('This task can change only the database it was sent from. Open that database and ask there.'), { status: 403 });
    }
  }

  function propose({ taskId, title, rationale, ...change }) {
    const cleanTaskId = text(taskId, 'taskId', 120);
    const cleanTitle = text(title, 'title', 160);
    const cleanRationale = text(rationale, 'rationale', 1200);
    const clean = validateDatabaseChange(change, readDatabase);
    checkScope(claimedTask(cleanTaskId), clean);
    assertProposalBudget(run, cleanTaskId);
    const id = randomUUID();
    const timestamp = now();
    return inTransaction(() => {
      run(`MATCH (task:Task {id: $taskId}) MATCH (agent:Agent {id: $agentId})
        CREATE (proposal:Proposal {id: $id, kind: 'database', title: $title, rationale: $rationale, changes: $changes, status: 'pending', createdAt: $now})
        CREATE (task)-[:HAS_PROPOSAL]->(proposal)
        MERGE (agent)-[:CREATED]->(proposal)
        SET task.status = 'waiting_approval', task.updatedAt = $now, agent.lastSeenAt = $now
        RETURN proposal.id AS id`, { taskId: cleanTaskId, agentId, id, title: cleanTitle, rationale: cleanRationale, changes: JSON.stringify(clean), now: timestamp });
      if (clean.databaseId) {
        run('MATCH (p:Proposal {id: $id}), (d:Database {id: $databaseId}) CREATE (p)-[:PROPOSES_CHANGE_TO]->(d) RETURN p.id AS id', { id, databaseId: clean.databaseId });
      }
      return { id, kind: 'database', title: cleanTitle, status: 'pending', changes: clean };
    });
  }

  /** Apply a pending database proposal. Everything is validated again first, so nothing applies halfway on bad input. */
  function approve(proposalId) {
    return inTransaction(() => applyApproved(proposalId));
  }

  function applyApproved(proposalId) {
    const proposal = run(`MATCH (task:Task)-[:HAS_PROPOSAL]->(p:Proposal {id: $id, kind: 'database'})
      RETURN task.id AS taskId, p.status AS status, p.changes AS changes`, { id: proposalId })[0];
    if (!proposal || proposal.status !== 'pending') throw new Error('This proposal is no longer awaiting review.');
    const change = validateDatabaseChange(JSON.parse(proposal.changes), readDatabase);
    const task = run(`MATCH (task:Task {id: $taskId}) OPTIONAL MATCH (task)-[:NEEDS_CONTEXT]->(page)
      RETURN labels(page)[0] AS pageType, page.id AS pageId`, { taskId: proposal.taskId })[0];
    checkScope(task, change);
    let database;
    if (change.newDatabase) {
      database = databases.createDatabase({ title: change.newDatabase.title });
      database = databases.updateDatabase({ databaseId: database.id, properties: change.newDatabase.properties });
    } else {
      database = readDatabase(change.databaseId);
      if (change.addProperties.length) database = databases.updateDatabase({ databaseId: database.id, properties: [...database.properties, ...change.addProperties] });
    }
    for (const row of change.addRows) {
      const added = databases.addRow({ databaseId: database.id, title: row.title, body: row.body });
      if (Object.keys(row.values).length) databases.updateRowValues({ databaseId: database.id, noteId: added.id, values: row.values });
    }
    for (const row of change.updateRows) databases.updateRowValues({ databaseId: database.id, noteId: row.noteId, values: row.values });
    const timestamp = now();
    return inTransaction(() => {
      run(`MATCH (task:Task)-[:HAS_PROPOSAL]->(p:Proposal {id: $id}) MATCH (d:Database {id: $databaseId})
        SET p.status = 'approved', p.decidedAt = $now, task.status = 'succeeded', task.updatedAt = $now
        MERGE (p)-[:PROPOSES_CHANGE_TO]->(d)
        CREATE (review:ReviewDecision {id: $reviewId, decision: 'approved', createdAt: $now})
        CREATE (review)-[:APPROVES]->(p)
        CREATE (review)-[:UPDATES]->(d)
        RETURN p.id AS id`, { id: proposalId, databaseId: database.id, reviewId: randomUUID(), now: timestamp });
      return { databaseId: database.id, decision: 'approved' };
    });
  }

  function listProposals() {
    return run(`MATCH (task:Task)-[:HAS_PROPOSAL]->(p:Proposal {kind: 'database'}) OPTIONAL MATCH (p)-[:PROPOSES_CHANGE_TO]->(d:Database)
      RETURN task.id AS taskId, p.id AS id, p.title AS title, p.rationale AS rationale, p.status AS status, p.createdAt AS createdAt,
        p.changes AS changes, d.id AS databaseId, d.title AS databaseTitle`)
      .map((row) => {
        const changes = JSON.parse(row.changes);
        return { ...row, kind: 'database', changes, createdId: changes.newDatabase ? row.databaseId : null, citations: [] };
      });
  }

  return { propose, approve, listProposals };
}
