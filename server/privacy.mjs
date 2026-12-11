import { createHash, randomUUID } from 'node:crypto';

// What the cloud model behind a local agent may see. Everything the agent receives passes
// through here first:
// - Confidential pages are never sent. A page is confidential when it, a page above it
//   (CHILD_OF), or the database it is a row of (HAS_ROW) is marked; Relate answers that with
//   one graph query, so marking a page covers everything under it.
// - Sensitive values in the text that is sent (the person's own terms, plus detected emails,
//   phone numbers, card numbers, ID numbers and secret-looking tokens) become placeholders such
//   as ⟦EMAIL_1a2b3c4d⟧. When the agent's proposal comes back, placeholders are matched back to
//   the original values before anything is saved.

const MAX_TERMS = 200;
const MAX_MAPPINGS = 20000;
const TOKEN = /⟦([A-Z]+)_([0-9a-f]{8})⟧/g;

function luhn(digits) {
  let sum = 0;
  for (let index = 0; index < digits.length; index += 1) {
    let digit = Number(digits[digits.length - 1 - index]);
    if (index % 2 === 1) { digit *= 2; if (digit > 9) digit -= 9; }
    sum += digit;
  }
  return sum % 10 === 0;
}

/** Built-in detectors, applied after the person's own terms. Order matters: longer, more specific first. */
export const DETECTORS = [
  { kind: 'SECRET', pattern: /\b(?:sk-[A-Za-z0-9_-]{16,}|gh[pousr]_[A-Za-z0-9]{20,}|AKIA[0-9A-Z]{16}|xox[abpr]-[A-Za-z0-9-]{10,}|AIza[0-9A-Za-z_-]{30,})\b/g },
  { kind: 'EMAIL', pattern: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/g },
  { kind: 'CARD', pattern: /\b(?:\d[ -]?){13,19}\b/g, accept: (value) => luhn(value.replace(/\D/g, '')) },
  { kind: 'PHONE', pattern: /(?:\+\d{1,3}[ -]?)?\(?0?\d{1,4}\)?[ -]\d{1,4}[ -]\d{3,4}\b|\b0\d{9,10}\b/g },
  { kind: 'IDNUM', pattern: /\b\d{4}[ -]?\d{4}[ -]?\d{4}\b/g },
];

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function createPrivacy({ run, inTransaction, now, workspaceId }) {
  const mappings = new Map();

  function tokenFor(kind, value) {
    const token = `⟦${kind}_${createHash('sha256').update(`${kind}\0${value}`).digest('hex').slice(0, 8)}⟧`;
    if (!mappings.has(token)) {
      if (mappings.size >= MAX_MAPPINGS) mappings.delete(mappings.keys().next().value);
      mappings.set(token, value);
    }
    return token;
  }

  function listTerms() {
    return run('MATCH (term:SensitiveTerm) RETURN term.id AS id, term.value AS value ORDER BY term.value');
  }

  function addTerm(value) {
    if (typeof value !== 'string' || value.trim().length < 2 || value.trim().length > 120) throw new TypeError('A term must be 2 to 120 characters.');
    const clean = value.trim();
    const terms = listTerms();
    if (terms.length >= MAX_TERMS) throw new TypeError(`At most ${MAX_TERMS} terms.`);
    if (terms.some((term) => term.value.toLowerCase() === clean.toLowerCase())) return terms.find((term) => term.value.toLowerCase() === clean.toLowerCase());
    return inTransaction(() => run(`MATCH (w:Workspace {id: $workspaceId})
      CREATE (term:SensitiveTerm {id: $id, value: $value, createdAt: $now}) CREATE (w)-[:PROTECTS]->(term)
      RETURN term.id AS id, term.value AS value`, { workspaceId, id: randomUUID(), value: clean, now: now() })[0]);
  }

  function removeTerm(id) {
    if (typeof id !== 'string' || id.length > 120) throw new TypeError('id must be a term id');
    run('MATCH (term:SensitiveTerm {id: $id}) DETACH DELETE term', { id });
    return { removed: id };
  }

  function setConfidential({ id, confidential }) {
    if (typeof id !== 'string' || id.length > 120 || typeof confidential !== 'boolean') throw new TypeError('Give a page id and confidential true or false.');
    const row = run('MATCH (page {id: $id}) WHERE page:Note OR page:Database SET page.confidential = $confidential RETURN page.id AS id', { id, confidential })[0];
    if (!row) throw Object.assign(new Error('The page is unavailable.'), { status: 404 });
    return { id, confidential };
  }

  /** Ids of every page and database that must not leave this device, marked or inherited. */
  function confidentialIds() {
    return new Set(run(`MATCH (page) WHERE (page:Note OR page:Database) AND (
        page.confidential = true
        OR EXISTS { MATCH (page)-[:CHILD_OF*1..20]->(above) WHERE above.confidential = true }
        OR EXISTS { MATCH (d:Database)-[:HAS_ROW]->(page) WHERE d.confidential = true
          OR EXISTS { MATCH (d)-[:CHILD_OF*1..20]->(above) WHERE above.confidential = true } })
      RETURN page.id AS id`).map((row) => row.id));
  }

  function redactText(text, terms) {
    if (typeof text !== 'string' || !text) return text;
    let out = text;
    // One pass over all terms (longest first), so a short term can never match inside a placeholder
    // that a longer term has just produced.
    if (terms.length) {
      const kinds = new Map(terms.map((term) => [term.value.toLowerCase(), term.kind]));
      const pattern = new RegExp(terms.map((term) => escapeRegExp(term.value)).join('|'), 'gi');
      out = out.replace(pattern, (match) => tokenFor(kinds.get(match.toLowerCase()) ?? 'TERM', match));
    }
    for (const detector of DETECTORS) {
      out = out.replace(detector.pattern, (match) => (detector.accept && !detector.accept(match) ? match : tokenFor(detector.kind, match)));
    }
    return out;
  }

  /** Replace sensitive values in every string of a payload for the agent. */
  function redact(value) {
    // The person's terms, plus the titles of confidential pages: a [[link]] or a mention in an
    // open page must not reveal that a confidential page exists or what it is called.
    const hidden = confidentialIds();
    const titles = hidden.size ? run('MATCH (page) WHERE page.id IN $ids RETURN page.title AS title', { ids: [...hidden] })
      .map((row) => row.title).filter((title) => typeof title === 'string' && title.trim().length >= 2) : [];
    const terms = [...listTerms().map((term) => ({ value: term.value, kind: 'TERM' })), ...titles.map((title) => ({ value: title.trim(), kind: 'PAGE' }))]
      .sort((a, b) => b.value.length - a.value.length);
    const walk = (item) => {
      if (typeof item === 'string') return redactText(item, terms);
      if (Array.isArray(item)) return item.map(walk);
      if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item).map(([key, child]) => [key, walk(child)]));
      return item;
    };
    return walk(value);
  }

  /**
   * Put the original values back into what the agent sent. With `strict`, a placeholder this
   * app never issued is refused, so a guessed or garbled one cannot reach a page.
   */
  function restore(value, { strict = true } = {}) {
    const walk = (item) => {
      if (typeof item === 'string') {
        return item.replace(TOKEN, (token) => {
          if (mappings.has(token)) return mappings.get(token);
          if (strict) throw new TypeError(`Unknown placeholder ${token}. Keep placeholders exactly as you received them.`);
          return token;
        });
      }
      if (Array.isArray(item)) return item.map(walk);
      if (item && typeof item === 'object') return Object.fromEntries(Object.entries(item).map(([key, child]) => [key, walk(child)]));
      return item;
    };
    return walk(value);
  }

  /** Drop anything confidential from a list of graph items (context or search results). */
  function withoutConfidential(items, hidden = confidentialIds()) {
    return (items ?? []).filter((item) => ![item.id, item.sourceId, ...(item.nodePath ?? [])].some((id) => id && hidden.has(id)));
  }

  return { listTerms, addTerm, removeTerm, setConfidential, confidentialIds, redact, restore, withoutConfidential };
}
