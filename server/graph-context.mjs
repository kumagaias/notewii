// Connected-context queries for the Relate graph.
// Workspace and Agent nodes connect to almost everything, so traversals never pass
// through them: otherwise every note would become "connected" to every other note.

export const CONTEXT_DEPTH = 3;
const CONTEXT_LIMIT = 40;
const CITATION_LIMIT = 8;
const WIKI_LINK_LIMIT = 20;
const CITABLE_TYPES = new Set(['Note', 'Decision', 'Evidence', 'Check']);

const NODE_TITLE = 'coalesce(context.title, context.name, context.summary, context.quote, context.result, context.decision)';
const NODE_DETAIL = 'coalesce(context.summary, context.quote, context.body, context.prompt, context.rationale)';
const HUB_FREE_PATH = 'NONE(hub IN nodes(path) WHERE hub:Workspace OR hub:Agent)';

function clip(value, maxLength) {
  if (typeof value !== 'string') return value ?? null;
  return value.length > maxLength ? `${value.slice(0, maxLength - 1)}…` : value;
}

/** Keep the shortest path per node; rows must already be ordered by depth. */
function shortestPerNode(rows) {
  const seen = new Map();
  for (const row of rows) {
    if (!seen.has(row.id)) seen.set(row.id, row);
  }
  return [...seen.values()];
}

/** Nodes reachable from one note without passing through hub nodes. */
export function noteContext(run, noteId, { depth = CONTEXT_DEPTH, limit = CONTEXT_LIMIT } = {}) {
  if (!Number.isInteger(depth) || depth < 1 || depth > CONTEXT_DEPTH) throw new RangeError('Context depth is out of range.');
  const note = run('MATCH (note:Note {id: $noteId}) RETURN note.id AS id, note.title AS title, note.body AS body', { noteId })[0];
  if (!note) return null;
  const cypher = `MATCH path = (source:Note {id: $noteId})-[*1..${depth}]-(context)
    WHERE ${HUB_FREE_PATH} AND context.id <> $noteId
    RETURN context.id AS id, labels(context)[0] AS type, ${NODE_TITLE} AS title, ${NODE_DETAIL} AS detail,
      [r IN relationships(path) | type(r)] AS relationPath, [n IN nodes(path) | n.id] AS nodePath, [n IN nodes(path)[1..-1] | coalesce(n.title, n.name, n.summary, n.quote, n.result)] AS viaTitles, [n IN nodes(path)[1..-1] | labels(n)[0]] AS viaTypes,
      length(path) AS depth
    LIMIT 2000`;
  // Sorting in JS lets Relate stop at LIMIT instead of materialising every path first.
  const rows = run(cypher, { noteId }).sort((a, b) => a.depth - b.depth || String(a.title).localeCompare(String(b.title)));
  const items = shortestPerNode(rows).slice(0, limit).map((row) => ({ ...row, detail: clip(row.detail, 400) }));
  const ids = [note.id, ...items.map((item) => item.id)];
  const relationships = run(`MATCH (a)-[r]->(b) WHERE a.id IN $ids AND b.id IN $ids
    RETURN a.id AS sourceId, b.id AS targetId, type(r) AS type`, { ids });
  return { note: { id: note.id, title: note.title }, items, relationships, cypher };
}

/** Keyword search over notes, returning each match's hub-free neighbourhood. */
export function searchContext(run, query, limit) {
  const rows = run(`MATCH (source:Note)
    WHERE toLower(source.title) CONTAINS toLower($query) OR toLower(source.body) CONTAINS toLower($query)
    MATCH path = (source)-[*0..2]-(context)
    WHERE ${HUB_FREE_PATH}
    RETURN source.id AS sourceId, source.title AS sourceTitle, context.id AS id,
      ${NODE_TITLE} AS title, labels(context)[0] AS type,
      [r IN relationships(path) | type(r)] AS relationPath, [n IN nodes(path) | n.id] AS nodePath, [n IN nodes(path)[1..-1] | coalesce(n.title, n.name, n.summary, n.quote, n.result)] AS viaTitles, [n IN nodes(path)[1..-1] | labels(n)[0]] AS viaTypes, length(path) AS depth
    ORDER BY depth, title`, { query });
  const seen = new Set();
  const unique = [];
  for (const row of rows) {
    const key = `${row.sourceId}:${row.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    unique.push(row);
  }
  return unique.slice(0, limit);
}

/**
 * Validate that every cited node is connected to the target note.
 * An agent cannot cite something that is not part of the note's graph context.
 */
export function validateCitations(run, noteId, citedNodeIds = []) {
  if (!Array.isArray(citedNodeIds)) throw new TypeError('citedNodeIds must be a list');
  if (citedNodeIds.length > CITATION_LIMIT) throw new TypeError(`citedNodeIds accepts at most ${CITATION_LIMIT} items`);
  const unique = [...new Set(citedNodeIds)];
  if (unique.some((id) => typeof id !== 'string' || !id.trim() || id.length > 120)) {
    throw new TypeError('citedNodeIds must contain node ids');
  }
  if (!unique.length) return [];
  const context = noteContext(run, noteId);
  if (!context) throw new Error('The selected note is unavailable.');
  const reachable = new Map(context.items.map((item) => [item.id, item]));
  const invalid = unique.filter((id) => !reachable.has(id) || !CITABLE_TYPES.has(reachable.get(id).type));
  if (invalid.length) {
    throw new TypeError('Citations must be notes, decisions, evidence or checks connected to the target note.');
  }
  return unique;
}

/** Titles referenced as [[Note title]] in a note body. */
export function parseWikiLinks(body) {
  const titles = new Set();
  for (const match of body.matchAll(/\[\[([^[\]\n]{1,160})\]\]/g)) {
    const title = match[1].trim();
    if (title) titles.add(title.toLowerCase());
    if (titles.size >= WIKI_LINK_LIMIT) break;
  }
  return [...titles];
}

/** Replace a note's LINKS_TO relationships with the [[links]] found in its body. */
export function syncWikiLinks(run, noteId, body) {
  run('MATCH (:Note {id: $noteId})-[link:LINKS_TO]->() DELETE link', { noteId });
  const titles = parseWikiLinks(body);
  if (!titles.length) return [];
  return run(`MATCH (note:Note {id: $noteId})
    MATCH (target:Note) WHERE toLower(target.title) IN $titles AND target.id <> $noteId
    MERGE (note)-[:LINKS_TO]->(target)
    RETURN DISTINCT target.id AS id, target.title AS title`, { noteId, titles });
}

/** Citations of each proposal with the graph path that connects them to the note. */
export function proposalCitations(run, proposals) {
  if (!proposals.length) return new Map();
  const rows = run(`MATCH (proposal:Proposal)-[:CITES]->(context) WHERE proposal.id IN $ids
    RETURN proposal.id AS proposalId, context.id AS id, labels(context)[0] AS type, ${NODE_TITLE} AS title`, {
    ids: proposals.map((proposal) => proposal.id),
  });
  const contexts = new Map();
  const result = new Map();
  for (const row of rows) {
    const proposal = proposals.find((item) => item.id === row.proposalId);
    if (!contexts.has(proposal.noteId)) contexts.set(proposal.noteId, noteContext(run, proposal.noteId));
    const path = contexts.get(proposal.noteId)?.items.find((item) => item.id === row.id);
    const citations = result.get(row.proposalId) ?? [];
    citations.push({ id: row.id, type: row.type, title: row.title, relationPath: path?.relationPath ?? null });
    result.set(row.proposalId, citations);
  }
  return result;
}
