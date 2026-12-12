import { randomUUID } from 'node:crypto';

// An agent's proposal to create a new page, optionally as a sub-page of the page the task was
// sent from. Stored as a pending (:Proposal {kind: 'page'}); only the app creates the page,
// after approval or by auto-apply. Creating is additive: it never changes an existing page.

export const MAX_PROPOSALS_PER_TASK = 5;

/** One message can lead to a few changes, not an unbounded number of them. */
export function assertProposalBudget(run, taskId) {
  const count = run('MATCH (:Task {id: $taskId})-[:HAS_PROPOSAL]->(p:Proposal) RETURN count(p) AS count', { taskId })[0]?.count ?? 0;
  if (count >= MAX_PROPOSALS_PER_TASK) {
    throw Object.assign(new Error(`A task can make at most ${MAX_PROPOSALS_PER_TASK} changes. Ask again in a new message for more.`), { status: 429 });
  }
}

/** The pages and databases one task led to, oldest first. */
export function createdBy(taskId, proposals) {
  return proposals.filter((item) => item.taskId === taskId && item.status === 'approved' && item.createdId)
    .sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)))
    .map((item) => ({ kind: item.kind === 'database' ? 'database' : 'note', id: item.createdId }));
}

function text(value, field, max, { required = true } = {}) {
  if (typeof value !== 'string') throw new TypeError(`${field} must be text`);
  const trimmed = value.trim();
  if (required && !trimmed) throw new TypeError(`${field} is required`);
  if (trimmed.length > max) throw new TypeError(`${field} is too long`);
  return trimmed;
}

export function createPageProposals({ run, inTransaction, now, agentId, createNote, movePage }) {
  function taskPage(taskId) {
    const task = run(`MATCH (task:Task {id: $taskId}) OPTIONAL MATCH (task)-[:NEEDS_CONTEXT]->(page)
      OPTIONAL MATCH (d:Database)-[:HAS_ROW]->(page) OPTIONAL MATCH (d)-[:CHILD_OF]->(above:Note)
      RETURN task.status AS status, labels(page)[0] AS pageType, page.id AS pageId, d.id AS databaseId, above.id AS aboveId`, { taskId })[0];
    if (!task) throw new Error('The task is unavailable.');
    // Pages cannot sit inside a database row, so a sub-page asked for there goes next to its database.
    return { ...task, parentId: task.databaseId ? task.aboveId ?? null : task.pageId };
  }

  function propose({ taskId, title, rationale, pageTitle, body = '', asSubpage = false }) {
    const cleanTaskId = text(taskId, 'taskId', 120);
    const page = { title: text(pageTitle, 'pageTitle', 160), body: text(body, 'body', 12000, { required: false }), asSubpage: asSubpage === true };
    const task = taskPage(cleanTaskId);
    if (!['in_progress', 'waiting_approval'].includes(task.status)) {
      throw Object.assign(new Error('Claim this task with get_next_task before proposing a change.'), { status: 409 });
    }
    // A sub-page goes under the page the task was sent from, and only under a page (not a database).
    if (page.asSubpage && task.pageType !== 'Note') throw new TypeError('A sub-page can only be created under the page the task was sent from.');
    assertProposalBudget(run, cleanTaskId);
    const id = randomUUID();
    const timestamp = now();
    run(`MATCH (task:Task {id: $taskId}) MATCH (agent:Agent {id: $agentId})
      CREATE (proposal:Proposal {id: $id, kind: 'page', title: $title, rationale: $rationale, changes: $changes, status: 'pending', createdAt: $now})
      CREATE (task)-[:HAS_PROPOSAL]->(proposal)
      MERGE (agent)-[:CREATED]->(proposal)
      SET task.status = 'waiting_approval', task.updatedAt = $now, agent.lastSeenAt = $now
      RETURN proposal.id AS id`, {
      taskId: cleanTaskId, agentId, id, title: text(title, 'title', 160), rationale: text(rationale, 'rationale', 1200),
      changes: JSON.stringify({ ...page, parentId: page.asSubpage ? task.parentId : null }), now: timestamp,
    });
    return { id, kind: 'page', status: 'pending', page };
  }

  function approve(proposalId) {
    return inTransaction(() => {
      const proposal = run(`MATCH (task:Task)-[:HAS_PROPOSAL]->(p:Proposal {id: $id, kind: 'page'})
        RETURN p.status AS status, p.changes AS changes`, { id: proposalId })[0];
      if (!proposal || proposal.status !== 'pending') throw new Error('This proposal is no longer awaiting review.');
      const page = JSON.parse(proposal.changes);
      const note = createNote({ title: page.title, body: page.body });
      if (page.parentId) movePage({ id: note.id, parentId: page.parentId, index: 10000 });
      const timestamp = now();
      run(`MATCH (task:Task)-[:HAS_PROPOSAL]->(p:Proposal {id: $id}) MATCH (note:Note {id: $noteId})
        SET p.status = 'approved', p.decidedAt = $now, task.status = 'succeeded', task.updatedAt = $now
        MERGE (p)-[:PROPOSES_CHANGE_TO]->(note)
        CREATE (review:ReviewDecision {id: $reviewId, decision: 'approved', createdAt: $now})
        CREATE (review)-[:APPROVES]->(p)
        CREATE (review)-[:UPDATES]->(note)
        RETURN p.id AS id`, { id: proposalId, noteId: note.id, reviewId: randomUUID(), now: timestamp });
      return { noteId: note.id, decision: 'approved' };
    });
  }

  function listProposals() {
    return run(`MATCH (task:Task)-[:HAS_PROPOSAL]->(p:Proposal {kind: 'page'}) OPTIONAL MATCH (p)-[:PROPOSES_CHANGE_TO]->(n:Note)
      RETURN task.id AS taskId, n.id AS createdId, p.id AS id, p.title AS title, p.rationale AS rationale, p.status AS status, p.createdAt AS createdAt, p.changes AS changes`)
      .map((row) => ({ ...row, kind: 'page', changes: JSON.parse(row.changes), citations: [] }));
  }

  return { propose, approve, listProposals };
}
