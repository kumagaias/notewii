// Impact paths may only pass through knowledge nodes (not tasks, proposals or hubs).
// Graph questions that motivate using Relate: multi-hop impact, shortest connections,
// missing patterns and review lineage. Each result carries the static Cypher it ran.
import { randomUUID } from 'node:crypto';

const HUB_FREE = (path) => `NONE(hub IN nodes(${path}) WHERE hub:Workspace OR hub:Agent)`;
const TITLE = (node) => `coalesce(${node}.title, ${node}.name, ${node}.summary, ${node}.quote, ${node}.result, ${node}.decision)`;
const GAP_LIMIT = 20;

// Only knowledge relationships are followed, and Relate stops at LIMIT before sorting (sorted in JS),
// so a note linked from hundreds of others stays cheap.
export const IMPACT_CYPHER = `MATCH path = (note:Note {id: $noteId})-[:FOLLOWS_DECISION|SUPPORTS|VALIDATES|GROUNDED_IN|LINKS_TO|SUPPORTED_BY*1..3]-(other:Note)
WHERE other.id <> $noteId
  AND ALL(step IN nodes(path)[1..-1] WHERE step:Decision OR step:Evidence OR step:Check OR step:Note)
RETURN other.id AS id, other.title AS title, length(path) AS depth,
  [n IN nodes(path)[1..-1] | {type: labels(n)[0], title: ${TITLE('n')}}] AS via,
  [r IN relationships(path) | type(r)] AS relationPath
LIMIT 500`;

export const PATH_CYPHER = `MATCH (from:Note {id: $fromId}), (to:Note {id: $toId})
MATCH path = shortestPath((from)-[*..6]-(to))
WHERE ${HUB_FREE('path')}
RETURN [n IN nodes(path) | {id: n.id, type: labels(n)[0], title: ${TITLE('n')}}] AS steps,
  [r IN relationships(path) | type(r)] AS relationships
LIMIT 1`;

export const GAPS_CYPHER = {
  decisionsWithoutEvidence: `MATCH (decision:Decision)
WHERE NOT EXISTS { (:Evidence)-[:SUPPORTS]->(decision) }
OPTIONAL MATCH (note:Note)-[:FOLLOWS_DECISION]->(decision)
RETURN decision.id AS id, decision.title AS title, collect(note.id)[0] AS noteId
ORDER BY title LIMIT ${GAP_LIMIT}`,
  decisionsWithoutChecks: `MATCH (decision:Decision)
WHERE NOT EXISTS { (:Check)-[:VALIDATES]->(decision) }
OPTIONAL MATCH (note:Note)-[:FOLLOWS_DECISION]->(decision)
RETURN decision.id AS id, decision.title AS title, collect(note.id)[0] AS noteId
ORDER BY title LIMIT ${GAP_LIMIT}`,
  notesWithoutEvidence: `MATCH (note:Note)
WHERE NOT EXISTS {
  MATCH path = (note)-[*1..2]-(:Evidence)
  WHERE ${HUB_FREE('path')}
}
RETURN note.id AS id, note.title AS title, note.id AS noteId
ORDER BY title LIMIT ${GAP_LIMIT}`,
};

export const HISTORY_CYPHER = `MATCH (review:ReviewDecision)-[:APPROVES|REJECTS]->(proposal:Proposal)-[:PROPOSES_CHANGE_TO]->(:Note {id: $noteId})
OPTIONAL MATCH (agent:Agent)-[:CREATED]->(proposal)
OPTIONAL MATCH (proposal)-[:CITES]->(cited)
RETURN review.id AS id, review.decision AS decision, review.reason AS reason, review.createdAt AS createdAt,
  proposal.title AS proposalTitle, collect(DISTINCT agent.name)[0] AS author,
  [title IN collect(DISTINCT ${TITLE('cited')}) WHERE title IS NOT NULL] AS citations
ORDER BY createdAt DESC LIMIT 20`;

const KNOWLEDGE = {
  Evidence: {
    create: `MATCH (note:Note {id: $noteId})
CREATE (item:Evidence {id: $id, title: $title, quote: $text, createdAt: $now})
CREATE (note)-[:GROUNDED_IN]->(item)
RETURN item.id AS id`,
    attach: `MATCH (item:Evidence {id: $id}), (decision:Decision {id: $decisionId})
CREATE (item)-[:SUPPORTS]->(decision) RETURN decision.id AS id`,
  },
  Decision: {
    create: `MATCH (note:Note {id: $noteId})
CREATE (item:Decision {id: $id, title: $title, summary: $text, createdAt: $now})
CREATE (note)-[:FOLLOWS_DECISION]->(item)
RETURN item.id AS id`,
  },
  Check: {
    create: `MATCH (note:Note {id: $noteId}), (decision:Decision {id: $decisionId})
CREATE (item:Check {id: $id, title: $title, result: $text, createdAt: $now})
CREATE (item)-[:VALIDATES]->(decision)
RETURN item.id AS id`,
  },
};

/** Other notes reachable through shared decisions, evidence, checks or links. */
export function noteImpact(run, noteId) {
  const seen = new Set();
  const notes = [];
  const rows = run(IMPACT_CYPHER, { noteId }).sort((a, b) => a.depth - b.depth || a.title.localeCompare(b.title));
  for (const row of rows) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    notes.push(row);
  }
  return { notes: notes.slice(0, 12), cypher: IMPACT_CYPHER };
}

/** Shortest chain of relationships between two notes, avoiding hub nodes. */
export function connectionPath(run, fromId, toId) {
  if (fromId === toId) return { found: false, steps: [], relationships: [], cypher: PATH_CYPHER };
  const row = run(PATH_CYPHER, { fromId, toId })[0];
  return row
    ? { found: true, steps: row.steps, relationships: row.relationships, cypher: PATH_CYPHER }
    : { found: false, steps: [], relationships: [], cypher: PATH_CYPHER };
}

/** Patterns that are missing from the graph: decisions without evidence or checks, notes without evidence. */
export function graphGaps(run) {
  const result = { cypher: GAPS_CYPHER };
  for (const [key, cypher] of Object.entries(GAPS_CYPHER)) result[key] = run(cypher);
  return result;
}

export function noteHistory(run, noteId) {
  return { entries: run(HISTORY_CYPHER, { noteId }), cypher: HISTORY_CYPHER };
}

/**
 * Add a knowledge node linked to a note. `kind` is an allowlist key; labels and
 * relationship types come from fixed query text, never from input.
 * `decisionId` must be a decision directly related to the note.
 */
export const DIRECT_DECISION_CYPHER = `MATCH (note:Note {id: $noteId})--(decision:Decision {id: $decisionId})
RETURN decision.id AS id LIMIT 1`;

export function addKnowledge(run, { noteId, kind, title, text, decisionId, now }) {
  const spec = Object.hasOwn(KNOWLEDGE, kind) ? KNOWLEDGE[kind] : null;
  if (!spec) throw new TypeError('kind must be Evidence, Decision or Check');
  if (kind === 'Check' && !decisionId) throw new TypeError('A check must validate a decision connected to this note.');
  if (decisionId && !run(DIRECT_DECISION_CYPHER, { noteId, decisionId }).length) {
    throw new TypeError('The decision must already be connected to this note.');
  }
  const id = randomUUID();
  const created = run(spec.create, { noteId, id, title, text, now, decisionId: decisionId ?? null })[0];
  if (!created) throw new Error('The selected note is unavailable.');
  if (kind === 'Evidence' && decisionId) run(spec.attach, { id, decisionId });
  return { id, kind, title };
}
