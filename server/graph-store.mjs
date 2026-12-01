import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { Database } from '@relate/relate';

const AGENT_ID = 'agent-local';
const WORKSPACE_ID = 'workspace-notewii';

const SEED_QUERY = `
CREATE
  (workspace:Workspace {id: $workspaceId, name: 'Personal', createdAt: $createdAt}),
  (capture:Note {id: 'note-capture', title: 'Field notes: offline capture', body: 'People want to write before deciding where an idea belongs. Keep capture on this device, then connect the evidence and follow-up work around it.'}),
  (review:Note {id: 'note-review-trail', title: 'A review trail people can trust', body: 'Every suggested change should show which note, decision and test support it. An agent may propose an update; a person decides whether it becomes permanent.'}),
  (decision:Decision {id: 'decision-local-first', title: 'Keep capture on this device', summary: 'The first draft stays local. Context can be gathered from linked notes without uploading the whole workspace.'}),
  (evidence:Evidence {id: 'evidence-interview-03', title: 'Interview 03: late-night notes', quote: 'I just need to jot the idea down. I can sort it out when I have a minute.'}),
  (task:Task {id: 'task-sample-review', title: 'Add source lineage before changes', prompt: 'Make the note review trail explain which decision and test support a proposed update.', status: 'waiting_approval', createdAt: $createdAt, updatedAt: $createdAt}),
  (check:Check {id: 'check-restart', title: 'Relaunch preserves notes', result: 'passed'}),
  (agent:Agent {id: $agentId, name: 'Local coding agent', lastSeenAt: null}),
  (proposal:Proposal {id: 'proposal-sample', title: 'Show source lineage in the note', proposedTitle: 'A review trail people can trust', proposedBody: 'Every suggested change should show the note, decision and test that support it. The agent records a proposal first. A person reviews the linked context and approves or rejects it before the note changes.', rationale: 'Connect the review promise to its decision and persistence check, so approval is based on visible evidence.', status: 'pending', createdAt: $createdAt}),
  (workspace)-[:HAS_NOTE]->(capture),
  (workspace)-[:HAS_NOTE]->(review),
  (capture)-[:GROUNDED_IN]->(evidence),
  (capture)-[:FOLLOWS_DECISION]->(decision),
  (evidence)-[:SUPPORTS]->(decision),
  (decision)-[:INFORMS]->(task),
  (task)-[:NEEDS_CONTEXT]->(review),
  (check)-[:VALIDATES]->(decision),
  (task)-[:HAS_PROPOSAL]->(proposal),
  (proposal)-[:PROPOSES_CHANGE_TO]->(review),
  (agent)-[:CREATED]->(proposal)
`;

function requiredText(value, field, maxLength) {
  if (typeof value !== 'string') throw new TypeError(`${field} must be text`);
  const normalized = value.trim();
  if (!normalized) throw new TypeError(`${field} is required`);
  if (normalized.length > maxLength) throw new TypeError(`${field} is too long`);
  return normalized;
}

function boundedText(value, field, maxLength) {
  if (typeof value !== 'string') throw new TypeError(`${field} must be text`);
  if (value.length > maxLength) throw new TypeError(`${field} is too long`);
  return value;
}

function rowOrNull(rows) {
  return rows.length ? rows[0] : null;
}

export function openGraphStore({ databasePath = resolve('data/notewii.rl'), now = () => new Date().toISOString() } = {}) {
  const resolvedPath = resolve(databasePath);
  mkdirSync(dirname(resolvedPath), { recursive: true });
  const database = Database.open(resolvedPath);
  const connection = database.connect();
  const run = (cypher, params = {}) => connection.query(cypher, params).rows;

  function seedIfEmpty() {
    if (run('MATCH (w:Workspace {id: $id}) RETURN w.id AS id', { id: WORKSPACE_ID }).length) return;
    connection.begin();
    try {
      run(SEED_QUERY, { workspaceId: WORKSPACE_ID, agentId: AGENT_ID, createdAt: now() });
      connection.commit();
    } catch (error) {
      try { connection.rollback(); } catch { /* The transaction may already be closed. */ }
      throw error;
    }
  }

  seedIfEmpty();

  function snapshot() {
    const workspace = rowOrNull(run('MATCH (w:Workspace {id: $id}) RETURN w.id AS id, w.name AS name', { id: WORKSPACE_ID }));
    const notes = run('MATCH (n:Note) RETURN n.id AS id, n.title AS title, n.body AS body ORDER BY n.title');
    const tasks = run('MATCH (t:Task) RETURN t.id AS id, t.title AS title, t.prompt AS prompt, t.status AS status, t.createdAt AS createdAt ORDER BY t.createdAt DESC');
    const proposals = run(`MATCH (p:Proposal)-[:PROPOSES_CHANGE_TO]->(n:Note)
      RETURN p.id AS id, p.title AS title, p.proposedTitle AS proposedTitle, p.proposedBody AS proposedBody,
        p.rationale AS rationale, p.status AS status, p.createdAt AS createdAt, n.id AS noteId, n.title AS noteTitle
      ORDER BY CASE p.status WHEN 'pending' THEN 0 ELSE 1 END, p.createdAt DESC`);
    const nodes = run(`MATCH (n) RETURN n.id AS id, labels(n)[0] AS type,
      coalesce(n.title, n.name, n.summary, n.quote, n.result) AS title`);
    const relationships = run('MATCH (a)-[r]->(b) RETURN a.id AS sourceId, b.id AS targetId, type(r) AS type');
    const counts = rowOrNull(run('MATCH (n) WITH count(n) AS nodes MATCH ()-[r]->() RETURN nodes, count(r) AS relationships')) ?? { nodes: 0, relationships: 0 };
    const agent = rowOrNull(run('MATCH (a:Agent {id: $id}) RETURN a.lastSeenAt AS lastSeenAt', { id: AGENT_ID }));
    return {
      workspace,
      notes,
      tasks,
      proposals,
      pendingCount: proposals.filter((proposal) => proposal.status === 'pending').length,
      graph: { nodes, relationships, counts },
      store: { path: 'data/notewii.rl', mode: 'single-file' },
      agent: { id: AGENT_ID, lastSeenAt: agent?.lastSeenAt ?? null },
    };
  }

  function createNote({ title, body = '' }) {
    const cleanTitle = requiredText(title, 'title', 160);
    const cleanBody = boundedText(body, 'body', 12000);
    const id = randomUUID();
    const createdAt = now();
    const row = rowOrNull(run(`MATCH (workspace:Workspace {id: $workspaceId})
      CREATE (note:Note {id: $id, title: $title, body: $body, createdAt: $now, updatedAt: $now})
      CREATE (workspace)-[:HAS_NOTE]->(note)
      RETURN note.id AS id, note.title AS title, note.body AS body`, {
      workspaceId: WORKSPACE_ID, id, title: cleanTitle, body: cleanBody, now: createdAt,
    }));
    if (!row) throw new Error('The workspace is unavailable.');
    return row;
  }

  function updateNote({ noteId, title, body }) {
    const cleanNoteId = requiredText(noteId, 'noteId', 120);
    const cleanTitle = requiredText(title, 'title', 160);
    const cleanBody = boundedText(body, 'body', 12000);
    const row = rowOrNull(run(`MATCH (note:Note {id: $id})
      SET note.title = $title, note.body = $body, note.updatedAt = $now
      RETURN note.id AS id, note.title AS title, note.body AS body`, {
      id: cleanNoteId, title: cleanTitle, body: cleanBody, now: now(),
    }));
    if (!row) throw new Error('The selected note is unavailable.');
    return row;
  }

  function searchContext(query, limit = 12) {
    const normalized = requiredText(query, 'query', 160);
    const boundedLimit = Number.isInteger(limit) ? Math.max(1, Math.min(limit, 24)) : 12;
    return run(`MATCH (source:Note)
      WHERE toLower(source.title) CONTAINS toLower($query)
        OR toLower(source.body) CONTAINS toLower($query)
      MATCH path = (source)-[*0..2]-(context)
      RETURN DISTINCT source.id AS sourceId, source.title AS sourceTitle, context.id AS id,
        coalesce(context.title, context.name, context.summary, context.quote, context.result) AS title,
        labels(context)[0] AS type, [r IN relationships(path) | type(r)] AS relationPath,
        length(path) AS depth
      ORDER BY depth, title
      LIMIT $limit`, { query: normalized, limit: boundedLimit });
  }

  function createTask({ title, prompt, noteId }) {
    const cleanTitle = requiredText(title, 'title', 160);
    const cleanPrompt = requiredText(prompt, 'prompt', 2400);
    const cleanNoteId = requiredText(noteId, 'noteId', 120);
    const createdAt = now();
    const row = rowOrNull(run(`MATCH (note:Note {id: $noteId})
      CREATE (task:Task {id: $id, title: $title, prompt: $prompt, status: 'queued', createdAt: $createdAt, updatedAt: $createdAt})
      CREATE (task)-[:NEEDS_CONTEXT]->(note)
      RETURN task.id AS id, task.title AS title, task.prompt AS prompt, task.status AS status, task.createdAt AS createdAt`, {
      id: randomUUID(), title: cleanTitle, prompt: cleanPrompt, noteId: cleanNoteId, createdAt,
    }));
    if (!row) throw new Error('The selected note is unavailable.');
    return row;
  }

  function getNextTask() {
    const timestamp = now();
    const row = rowOrNull(run(`MATCH (task:Task {status: 'queued'})
      WITH task ORDER BY task.createdAt LIMIT 1
      MATCH (task)-[:NEEDS_CONTEXT]->(note:Note)
      MATCH (agent:Agent {id: $agentId})
      SET task.status = 'in_progress', task.updatedAt = $now, agent.lastSeenAt = $now
      MERGE (task)-[:ASSIGNED_TO]->(agent)
      RETURN task.id AS id, task.title AS title, task.prompt AS prompt, task.status AS status,
        note.id AS noteId, note.title AS noteTitle, note.body AS noteBody`, { agentId: AGENT_ID, now: timestamp }));
    return row;
  }

  function createProposal({ taskId, noteId, title, body, rationale }) {
    const cleanTaskId = requiredText(taskId, 'taskId', 120);
    const cleanNoteId = requiredText(noteId, 'noteId', 120);
    const cleanTitle = requiredText(title, 'title', 160);
    const cleanBody = requiredText(body, 'body', 6000);
    const cleanRationale = requiredText(rationale, 'rationale', 1200);
    const timestamp = now();
    const row = rowOrNull(run(`MATCH (task:Task {id: $taskId})-[:NEEDS_CONTEXT]->(note:Note {id: $noteId})
      MATCH (agent:Agent {id: $agentId})
      CREATE (proposal:Proposal {id: $id, title: $title, proposedTitle: $title,
        proposedBody: $body, rationale: $rationale, status: 'pending', createdAt: $now})
      CREATE (task)-[:HAS_PROPOSAL]->(proposal)
      CREATE (proposal)-[:PROPOSES_CHANGE_TO]->(note)
      MERGE (agent)-[:CREATED]->(proposal)
      SET task.status = 'waiting_approval', task.updatedAt = $now, agent.lastSeenAt = $now
      RETURN proposal.id AS id, proposal.title AS title, proposal.proposedBody AS proposedBody,
        proposal.rationale AS rationale, proposal.status AS status, note.id AS noteId, note.title AS noteTitle`, {
      id: randomUUID(), taskId: cleanTaskId, noteId: cleanNoteId, title: cleanTitle,
      body: cleanBody, rationale: cleanRationale, agentId: AGENT_ID, now: timestamp,
    }));
    if (!row) throw new Error('The task or target note is unavailable.');
    return row;
  }

  function recordTaskResult({ taskId, status, summary, checks = '' }) {
    const cleanTaskId = requiredText(taskId, 'taskId', 120);
    const allowedStatus = new Set(['succeeded', 'blocked', 'failed']);
    if (!allowedStatus.has(status)) throw new TypeError('status must be succeeded, blocked, or failed');
    const cleanSummary = requiredText(summary, 'summary', 1600);
    if (typeof checks !== 'string' || checks.length > 1200) throw new TypeError('checks must be text under 1200 characters');
    const timestamp = now();
    const row = rowOrNull(run(`MATCH (task:Task {id: $taskId})
      MATCH (agent:Agent {id: $agentId})
      OPTIONAL MATCH (task)-[:HAS_PROPOSAL]->(pending:Proposal {status: 'pending'})
      WITH task, agent, count(pending) AS pendingProposalCount
      CREATE (result:Result {id: $id, status: $status, summary: $summary, checks: $checks, createdAt: $now})
      CREATE (task)-[:HAS_RESULT]->(result)
      MERGE (task)-[:ASSIGNED_TO]->(agent)
      SET task.status = CASE WHEN pendingProposalCount > 0 THEN 'waiting_approval' ELSE $status END,
        task.updatedAt = $now, agent.lastSeenAt = $now
      RETURN task.id AS taskId, task.status AS status, result.status AS outcome, result.summary AS summary, result.checks AS checks`, {
      taskId: cleanTaskId, agentId: AGENT_ID, id: randomUUID(), status, summary: cleanSummary, checks, now: timestamp,
    }));
    if (!row) throw new Error('The task is unavailable.');
    return row;
  }

  function decideProposal(proposalId, decision, reason = '') {
    const cleanId = requiredText(proposalId, 'proposalId', 120);
    const timestamp = now();
    connection.begin();
    try {
      const current = rowOrNull(run(`MATCH (proposal:Proposal {id: $id})-[:PROPOSES_CHANGE_TO]->(note:Note)
        RETURN proposal.status AS status, note.id AS noteId`, { id: cleanId }));
      if (!current || current.status !== 'pending') {
        connection.rollback();
        throw new Error('This proposal is no longer awaiting review.');
      }
      if (decision === 'approved') {
        const updated = rowOrNull(run(`MATCH (task:Task)-[:HAS_PROPOSAL]->(proposal:Proposal {id: $id})-[:PROPOSES_CHANGE_TO]->(note:Note)
          SET note.title = coalesce(proposal.proposedTitle, note.title),
            note.body = proposal.proposedBody, proposal.status = 'approved', proposal.decidedAt = $now,
            task.status = 'succeeded', task.updatedAt = $now
          CREATE (review:ReviewDecision {id: $reviewId, decision: 'approved', createdAt: $now})
          CREATE (review)-[:APPROVES]->(proposal)
          CREATE (review)-[:UPDATES]->(note)
          RETURN note.id AS noteId, note.title AS title, note.body AS body`, {
          id: cleanId, reviewId: randomUUID(), now: timestamp,
        }));
        if (!updated) throw new Error('The note could not be updated.');
        connection.commit();
        return { ...updated, decision: 'approved' };
      }
      if (decision === 'rejected') {
        const cleanReason = reason ? requiredText(reason, 'reason', 600) : 'Rejected by the reviewer.';
        const updated = rowOrNull(run(`MATCH (task:Task)-[:HAS_PROPOSAL]->(proposal:Proposal {id: $id})
          SET proposal.status = 'rejected', proposal.decidedAt = $now, proposal.rejectionReason = $reason,
            task.status = 'blocked', task.updatedAt = $now
          CREATE (review:ReviewDecision {id: $reviewId, decision: 'rejected', reason: $reason, createdAt: $now})
          CREATE (review)-[:REJECTS]->(proposal)
          RETURN proposal.id AS id, proposal.status AS status, task.status AS taskStatus`, {
          id: cleanId, reviewId: randomUUID(), now: timestamp, reason: cleanReason,
        }));
        if (!updated) throw new Error('The proposal could not be rejected.');
        connection.commit();
        return updated;
      }
      throw new TypeError('decision must be approved or rejected');
    } catch (error) {
      try { connection.rollback(); } catch { /* The transaction may already be closed. */ }
      throw error;
    }
  }

  function markAgentSeen() {
    run('MATCH (agent:Agent {id: $id}) SET agent.lastSeenAt = $now RETURN agent.id AS id', { id: AGENT_ID, now: now() });
  }

  return { snapshot, searchContext, createNote, updateNote, createTask, getNextTask, createProposal, recordTaskResult, decideProposal, markAgentSeen };
}
