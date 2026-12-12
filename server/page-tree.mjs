// The sidebar page tree, Notion style: pages and databases can be reordered and nested under
// a page. Nesting is a (child)-[:CHILD_OF]->(parent) edge, so Relate sees a page's parent and
// sub-pages as connections; the order among siblings is a `position` number.

function text(value, field) {
  if (typeof value !== 'string' || !value.trim() || value.length > 120) throw new TypeError(`${field} must be an id`);
  return value.trim();
}

const PAGE = '(page:Note OR page:Database) AND NOT EXISTS { MATCH (:Database)-[:HAS_ROW]->(page) }';

export function createPageTree({ run, inTransaction }) {
  /** Map of page id → {parentId, position} for every page and database. */
  function layout() {
    const rows = run(`MATCH (page) WHERE ${PAGE}
      OPTIONAL MATCH (page)-[:CHILD_OF]->(parent)
      RETURN page.id AS id, parent.id AS parentId, page.position AS position`);
    return new Map(rows.map((row) => [row.id, { parentId: row.parentId ?? null, position: row.position ?? null }]));
  }

  /** Move a page or database under `parentId` (a page, or null for the top level) at `index` among its siblings. */
  function movePage({ id, parentId = null, index }) {
    const pageId = text(id, 'id');
    const parent = parentId === null ? null : text(parentId, 'parentId');
    if (!Number.isInteger(index) || index < 0 || index > 10000) throw new TypeError('index must be a position in the list');
    const pages = layout();
    if (!pages.has(pageId)) throw Object.assign(new Error('The page is unavailable.'), { status: 404 });
    if (parent !== null) {
      const isPage = run(`MATCH (page:Note {id: $id}) WHERE ${PAGE} RETURN page.id AS id`, { id: parent }).length > 0;
      if (!isPage) throw new TypeError('Pages can only be nested under a page.');
      // Refuse to put a page inside itself or one of its own sub-pages.
      for (let current = parent, steps = 0; current !== null && steps < 100; current = pages.get(current)?.parentId ?? null, steps += 1) {
        if (current === pageId) throw new TypeError('A page cannot be moved inside itself.');
      }
    }
    const siblings = [...pages.entries()]
      .filter(([key, value]) => key !== pageId && value.parentId === parent)
      .sort(([, a], [, b]) => (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER))
      .map(([key]) => key);
    siblings.splice(Math.min(index, siblings.length), 0, pageId);
    return inTransaction(() => {
      run('MATCH (page {id: $id})-[link:CHILD_OF]->() DELETE link', { id: pageId });
      if (parent !== null) run('MATCH (page {id: $id}), (parent:Note {id: $parent}) CREATE (page)-[:CHILD_OF]->(parent) RETURN page.id AS id', { id: pageId, parent });
      run('UNWIND range(0, size($ids) - 1) AS i MATCH (page {id: $ids[i]}) SET page.position = i RETURN count(page) AS moved', { ids: siblings });
      return { id: pageId, parentId: parent, order: siblings };
    });
  }

  /** Favorites are for the person's own sidebar and home; the agent never sees them. */
  function setFavorite({ id, favorite }) {
    const pageId = text(id, 'id');
    if (typeof favorite !== 'boolean') throw new TypeError('favorite must be true or false');
    const row = run('MATCH (page {id: $id}) WHERE page:Note OR page:Database SET page.favorite = $favorite RETURN page.id AS id', { id: pageId, favorite })[0];
    if (!row) throw Object.assign(new Error('The page is unavailable.'), { status: 404 });
    return { id: pageId, favorite };
  }

  return { layout, movePage, setFavorite };
}
