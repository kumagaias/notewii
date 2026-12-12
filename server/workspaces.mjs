import { basename } from 'node:path';
import { parseRowValues } from './database-store.mjs';
import { checkFolder } from './workspace-folder.mjs';

// A workspace is a top-level page tied to a folder on this device. Messages sent from that page,
// or from anything under it, let the agent work on the folder's files. Each workspace has a
// Kanban board: a database under the page whose cards follow the agent's work on them.

const BOARD = {
  en: { title: 'Board', status: 'Status', columns: ['Todo', 'In progress', 'Needs approval', 'Done'] },
  ja: { title: 'カンバン', status: 'ステータス', columns: ['Todo', '進行中', '承認待ち', '完了'] },
};
const STATUS_ID = 'status';
const TODO = 0;
// Column index for each task status. A queued task has not started, so its card stays put. Work that failed
// or got stuck waits for the person: back in the first column, the agent would pick it up again and again.
const COLUMN = { in_progress: 1, waiting_approval: 2, blocked: 2, failed: 2, succeeded: 3 };
const UNNAMED = new Set(['Untitled', '無題']);
const MAX_PROMPT = 2400;

export function createWorkspaces({ run, inTransaction, databases, pageTree, createNote, createTask, dataDirectory }) {
  function boardOf(pageId) {
    return run('MATCH (d:Database)-[:CHILD_OF]->(page:Note {id: $id}) WHERE d.board IS NOT NULL AND page.workspacePath IS NOT NULL RETURN d.id AS id ORDER BY d.createdAt LIMIT 1', { id: pageId })[0]?.id ?? null;
  }

  function createBoard(pageId, locale) {
    const text = BOARD[locale] ?? BOARD.en;
    const board = databases.createDatabase({ title: text.title, locale });
    databases.updateDatabase({ databaseId: board.id, properties: [{ id: STATUS_ID, name: text.status, kind: 'select', options: text.columns }] });
    run('MATCH (d:Database {id: $id}) SET d.board = $board RETURN d.id AS id', { id: board.id, board: JSON.stringify({ propertyId: STATUS_ID, columns: text.columns }) });
    pageTree.movePage({ id: board.id, parentId: pageId, index: 0 });
  }

  /**
   * Tie a top-level page to a folder, or with `path: null` back to an ordinary page (its board stays).
   * Without an id, a page named after the folder is created for it.
   */
  function setWorkspace({ id, path, locale = 'en' }) {
    if (id === undefined) {
      const folder = checkFolder(path, { dataDirectory });
      return inTransaction(() => setWorkspace({ id: createNote({ title: basename(folder).slice(0, 160) }).id, path: folder, locale }));
    }
    const place = typeof id === 'string' ? pageTree.layout().get(id) : null;
    const isNote = place && run('MATCH (page:Note {id: $id}) RETURN page.id AS id', { id }).length > 0;
    if (!isNote) throw Object.assign(new Error('The page is unavailable.'), { status: 404 });
    if (path === null) {
      run('MATCH (page:Note {id: $id}) REMOVE page.workspacePath RETURN page.id AS id', { id });
      return { id, path: null };
    }
    if (place.parentId) throw new TypeError('Only a top-level page can be a workspace.');
    const folder = checkFolder(path, { dataDirectory });
    return inTransaction(() => {
      run('MATCH (page:Note {id: $id}) SET page.workspacePath = $folder RETURN page.id AS id', { id, folder });
      if (!boardOf(id)) createBoard(id, locale);
      return { id, path: folder, boardId: boardOf(id) };
    });
  }

  /** The folder for a task: that of the page it was sent from, or of the closest page above it. */
  function folderForTask(taskId) {
    const start = run(`MATCH (:Task {id: $taskId})-[:NEEDS_CONTEXT]->(page) OPTIONAL MATCH (d:Database)-[:HAS_ROW]->(page)
      RETURN coalesce(d.id, page.id) AS id`, { taskId })[0]?.id;
    if (!start) return null;
    const folders = new Map(run('MATCH (page:Note) WHERE page.workspacePath IS NOT NULL RETURN page.id AS id, page.workspacePath AS path').map((row) => [row.id, row.path]));
    const pages = pageTree.layout();
    for (let id = start, steps = 0; id && steps < 100; id = pages.get(id)?.parentId, steps += 1) {
      if (!folders.has(id)) continue;
      const saved = folders.get(id);
      // The folder may have been moved or replaced by a link since it was chosen.
      if (checkFolder(saved, { dataDirectory }) !== saved) throw new TypeError('The workspace folder has moved. Set it again.');
      return saved;
    }
    return null;
  }

  /** Move cards whose task changed status. Only a change moves a card, so one moved by hand stays there. */
  function syncBoards() {
    const changed = run(`MATCH (task:Task)-[:NEEDS_CONTEXT]->(card:Note)<-[:HAS_ROW]-(d:Database)
      WHERE d.board IS NOT NULL AND (task.boardStatus IS NULL OR task.boardStatus <> task.status)
      RETURN task.id AS taskId, task.status AS status, card.id AS noteId, d.id AS databaseId, d.board AS board, d.properties AS properties ORDER BY task.createdAt`);
    for (const row of changed) {
      run('MATCH (task:Task {id: $id}) SET task.boardStatus = $status RETURN task.id AS id', { id: row.taskId, status: row.status });
      const { propertyId, columns } = JSON.parse(row.board);
      const column = columns[COLUMN[row.status]];
      // The person may have removed the column or the status property.
      const property = JSON.parse(row.properties).find((item) => item.id === propertyId && item.kind === 'select');
      if (column && property?.options.includes(column)) databases.updateRowValues({ databaseId: row.databaseId, noteId: row.noteId, values: { [propertyId]: column } });
    }
  }

  /** Queue a task for every named card in the first column, and drop queued ones whose card has left it. Returns the new task ids. */
  function queueTodoCards() {
    const queued = [];
    const boards = run(`MATCH (d:Database)-[:CHILD_OF]->(page:Note) WHERE d.board IS NOT NULL AND page.workspacePath IS NOT NULL
      RETURN d.id AS id, d.board AS board, d.properties AS properties`);
    for (const row of boards) {
      const { propertyId, columns } = JSON.parse(row.board);
      const property = JSON.parse(row.properties).find((item) => item.id === propertyId && item.kind === 'select');
      // Without every column a finished card could stay in the first one and run again.
      if (!property || !columns.every((column) => property.options.includes(column))) continue;
      const cards = run('MATCH (:Database {id: $id})-[:HAS_ROW]->(n:Note) RETURN n.id AS id, n.title AS title, n.body AS body, n.values AS values ORDER BY n.createdAt', { id: row.id });
      const open = run(`MATCH (:Database {id: $id})-[:HAS_ROW]->(n:Note)<-[:NEEDS_CONTEXT]-(task:Task) WHERE task.status IN ['queued', 'in_progress', 'waiting_approval']
        RETURN task.id AS taskId, task.status AS status, task.fromBoard AS fromBoard, n.id AS cardId`, { id: row.id });
      for (const card of cards) {
        const isTodo = parseRowValues(card.values)[propertyId] === columns[TODO];
        const tasks = open.filter((task) => task.cardId === card.id);
        if (!isTodo) {
          for (const task of tasks.filter((item) => item.status === 'queued' && item.fromBoard)) {
            run("MATCH (task:Task {id: $id}) SET task.status = 'blocked', task.boardStatus = 'blocked' RETURN task.id AS id", { id: task.taskId });
          }
        } else if (!tasks.length && !UNNAMED.has(card.title)) {
          try {
            const task = createTask({ title: card.title, prompt: [card.title, card.body].filter(Boolean).join('\n\n').slice(0, MAX_PROMPT), noteId: card.id });
            run('MATCH (task:Task {id: $id}) SET task.fromBoard = true RETURN task.id AS id', { id: task.id });
            queued.push(task.id);
          } catch (error) {
            // Confidential cards are never sent to the agent, so they stay where they are.
            if (error.status !== 403) throw error;
          }
        }
      }
    }
    return queued;
  }

  /** For each task: the page it is about, the agent's latest recorded result, and the pages and databases it made or changed. */
  function taskDetails() {
    const details = new Map(run('MATCH (task:Task)-[:NEEDS_CONTEXT]->(page) RETURN task.id AS id, page.id AS pageId').map((row) => [row.id, { pageId: row.pageId, result: null, changed: [] }]));
    for (const row of run('MATCH (task:Task)-[:HAS_RESULT]->(result:Result) RETURN task.id AS id, result.summary AS summary ORDER BY result.createdAt')) {
      if (details.has(row.id)) details.get(row.id).result = row.summary;
    }
    for (const row of run(`MATCH (task:Task)-[:HAS_PROPOSAL]->(p:Proposal {status: 'approved'})-[:PROPOSES_CHANGE_TO]->(page)
      RETURN task.id AS id, page.id AS pageId, labels(page)[0] AS type ORDER BY p.createdAt`)) {
      const changed = details.get(row.id)?.changed;
      if (changed && !changed.some((page) => page.id === row.pageId)) changed.push({ kind: row.type === 'Database' ? 'database' : 'note', id: row.pageId });
    }
    return details;
  }

  /** Wrap a store function that can change a task, so boards follow it. */
  const following = (change) => (...args) => {
    const result = change(...args);
    syncBoards();
    return result;
  };

  return { setWorkspace, folderForTask, boardOf, queueTodoCards, taskDetails, following };
}
