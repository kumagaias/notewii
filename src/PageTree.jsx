import { useState } from 'react';
import { ChevronDown, Database, FileText, FolderCode, Lock, Plus } from 'lucide-react';
import { useT } from './i18n.js';

const order = (a, b) => (a.position ?? Number.MAX_SAFE_INTEGER) - (b.position ?? Number.MAX_SAFE_INTEGER) || (a.title ?? '').localeCompare(b.title ?? '');

export function PageIcon({ item, size = 16 }) {
  if (item.workspacePath) return <FolderCode size={size} />;
  return item.kind === 'database' ? <Database size={size} /> : <FileText size={size} />;
}

/** Turn the flat page and database lists into sibling lists keyed by parent id ('' is the top level). */
export function buildTree(pages, databases) {
  const items = [...pages.map((page) => ({ ...page, kind: 'note' })), ...databases.map((database) => ({ ...database, kind: 'database' }))];
  const ids = new Set(items.map((item) => item.id));
  const children = new Map();
  for (const item of items) {
    const key = item.parentId && ids.has(item.parentId) ? item.parentId : '';
    children.set(key, [...(children.get(key) ?? []), item]);
  }
  for (const list of children.values()) list.sort(order);
  return children;
}

/**
 * The sidebar page tree, Notion style. Drag a page or database onto the top or bottom edge of
 * another row to place it before or after; onto the middle of a page to nest it inside.
 * Database rows show under their database and stay in it. `show` picks the top-level items to list.
 */
export function PageTree({ label, show = () => true, pages, databases, notes, isActive, onOpen, onMove, onAddChild }) {
  const t = useT();
  const children = buildTree(pages, databases);
  // Workspaces start open and everything else closed; this holds the ids switched from that.
  const [switched, setSwitched] = useState(() => new Set());
  const isExpanded = (item) => Boolean(item.workspacePath) !== switched.has(item.id);
  const [dragId, setDragId] = useState(null);
  const [drop, setDrop] = useState(null);
  const toggle = (item, open = !isExpanded(item)) => setSwitched((current) => {
    const next = new Set(current);
    if (Boolean(item.workspacePath) !== open) next.add(item.id); else next.delete(item.id);
    return next;
  });

  function zone(event, item) {
    const box = event.currentTarget.getBoundingClientRect();
    const y = (event.clientY - box.top) / box.height;
    if (item.kind === 'note' && y > 0.28 && y < 0.72) return 'inside';
    return y < 0.5 ? 'before' : 'after';
  }

  function isInside(id, ancestorId) {
    for (let current = pages.find((page) => page.id === id) ?? databases.find((database) => database.id === id); current?.parentId;) {
      if (current.parentId === ancestorId) return true;
      current = pages.find((page) => page.id === current.parentId);
    }
    return false;
  }

  function finish(event, item, parentKey, index) {
    event.preventDefault();
    const where = drop?.id === item.id ? drop.where : null;
    setDrop(null);
    setDragId(null);
    const moving = event.dataTransfer.getData('text/notewii-page');
    if (!moving || !where || moving === item.id || isInside(item.id, moving)) return;
    if (where === 'inside') { toggle(item, true); onMove(moving, item.id, (children.get(item.id) ?? []).length); return; }
    const siblings = (children.get(parentKey) ?? []).filter((sibling) => sibling.id !== moving);
    const at = siblings.findIndex((sibling) => sibling.id === item.id);
    onMove(moving, parentKey || null, (at < 0 ? index : at) + (where === 'after' ? 1 : 0));
  }

  function renderItem(item, parentKey, index, depth) {
    // A workspace page shows its board itself, so the board is not repeated here.
    const kids = (children.get(item.id) ?? []).filter((kid) => !(item.workspacePath && kid.board));
    const rows = item.kind === 'database' ? item.rowIds.map((id) => notes.find((note) => note.id === id)).filter(Boolean) : [];
    const hasChildren = kids.length > 0 || rows.length > 0;
    const open = isExpanded(item);
    const dropClass = drop?.id === item.id ? ` drop-${drop.where}` : '';
    return <div key={item.id} className="tree-branch" role="treeitem" aria-expanded={hasChildren ? open : undefined} aria-selected={isActive(item)}>
      <div className={`page-row${isActive(item) ? ' page-row-active' : ''}${dragId === item.id ? ' page-row-dragging' : ''}${dropClass}`} style={{ paddingLeft: 4 + depth * 14 }}
        draggable onDragStart={(event) => { event.dataTransfer.setData('text/notewii-page', item.id); event.dataTransfer.effectAllowed = 'move'; setDragId(item.id); }}
        onDragEnd={() => { setDragId(null); setDrop(null); }}
        onDragOver={(event) => { if (!dragId || dragId === item.id || isInside(item.id, dragId)) return; event.preventDefault(); const where = zone(event, item); if (drop?.id !== item.id || drop.where !== where) setDrop({ id: item.id, where }); }}
        onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setDrop((current) => (current?.id === item.id ? null : current)); }}
        onDrop={(event) => finish(event, item, parentKey, index)}>
        <button className="tree-toggle icon-button" type="button" tabIndex={hasChildren ? 0 : -1} aria-hidden={!hasChildren} aria-label={open ? t('collapse') : t('expand')}
          style={{ visibility: hasChildren ? 'visible' : 'hidden' }} onClick={() => toggle(item)}><ChevronDown size={13} className={open ? '' : 'rotated'} /></button>
        <button className="page-select" type="button" onClick={() => onOpen({ kind: item.kind, id: item.id })}>
          <PageIcon item={item} size={15} /><span className="page-name">{item.title || t('untitled')}</span>
          {item.markedConfidential && <Lock size={12} className="tree-lock" aria-label={t('confidentialOn')} />}
        </button>
        {item.kind === 'note' && <button className="tree-add icon-button" type="button" aria-label={t('addSubpage')} title={t('addSubpage')} onClick={() => { toggle(item, true); onAddChild(item.id); }}><Plus size={13} /></button>}
      </div>
      {open && <div role="group">
        {kids.map((kid, kidIndex) => renderItem(kid, item.id, kidIndex, depth + 1))}
        {rows.map((row) => <button key={row.id} type="button" className={`page-row page-row-child${isActive({ kind: 'note', id: row.id }) ? ' page-row-active' : ''}`} style={{ paddingLeft: 34 + depth * 14 }} onClick={() => onOpen({ kind: 'note', id: row.id })}>
          <FileText size={14} /><span className="page-name">{row.title || t('untitled')}</span>
        </button>)}
      </div>}
    </div>;
  }

  return <div role="tree" aria-label={label}>{(children.get('') ?? []).map((item, index) => show(item) && renderItem(item, '', index, 0))}</div>;
}
