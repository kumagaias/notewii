import { useState } from 'react';
import { ArrowUpRight, Plus, Database, X } from 'lucide-react';
import { useT } from './i18n.js';
import { PropertyDialog } from './PropertyDialog.jsx';
import { BoardView } from './BoardView.jsx';

function RelationCell({ value = [], notes, rowId, onChange, t }) {
  const titles = new Map(notes.map((note) => [note.id, note.title]));
  const choices = notes.filter((note) => note.id !== rowId && !value.includes(note.id));
  return <div className="db-relation">
    {value.map((id) => <span className="db-chip" key={id}>{titles.get(id) ?? t('untitled')}
      <button type="button" aria-label={t('removeRelation', { title: titles.get(id) ?? '' })} onClick={() => onChange(value.filter((item) => item !== id))}><X size={12} /></button></span>)}
    {choices.length > 0 && <select className="db-relation-add" aria-label={t('addRelation')} value="" onChange={(event) => onChange([...value, event.target.value])}>
      <option value="">＋</option>
      {choices.map((note) => <option key={note.id} value={note.id}>{note.title}</option>)}
    </select>}
  </div>;
}

function Cell({ property, value, notes, rowId, onChange, t }) {
  const [draft, setDraft] = useState(value ?? '');
  if (property.kind === 'checkbox') return <input type="checkbox" aria-label={property.name} checked={value === true} onChange={(event) => onChange(event.target.checked)} />;
  if (property.kind === 'date') return <input type="date" aria-label={property.name} value={value ?? ''} onChange={(event) => onChange(event.target.value || null)} />;
  if (property.kind === 'select') return <select aria-label={property.name} value={value ?? ''} onChange={(event) => onChange(event.target.value || null)}>
    <option value="">—</option>
    {property.options.map((option) => <option key={option} value={option}>{option}</option>)}
  </select>;
  if (property.kind === 'relation') return <RelationCell value={value} notes={notes} rowId={rowId} onChange={onChange} t={t} />;
  return <input aria-label={property.name} value={draft} maxLength={500} onChange={(event) => setDraft(event.target.value)} onBlur={() => { if (draft !== (value ?? '')) onChange(draft); }} />;
}

function RowTitle({ row, t, onRename, onOpen }) {
  const [title, setTitle] = useState(row.title);
  const commit = () => { if (title.trim() && title !== row.title) onRename(title.trim()); else setTitle(row.title); };
  return <div className="db-row-title">
    <input aria-label={t('name')} value={title} maxLength={160} placeholder={t('untitled')} onChange={(event) => setTitle(event.target.value)} onBlur={commit}
      onKeyDown={(event) => { if (event.key === 'Enter' && !event.nativeEvent.isComposing) event.currentTarget.blur(); }} />
    <button className="icon-button" type="button" aria-label={t('openRow', { title: row.title })} title={t('openRow', { title: row.title })} onClick={onOpen}><ArrowUpRight size={15} /></button>
  </div>;
}

/** A Notion-style table, or a board when the database is one. Rows are notes. `embedded` leaves out the title. */
export function DatabaseView({ database, notes, tasks = [], embedded = false, onRename, onSaveText, onUpdateProperty, onAddRow, onUpdateRow, onRenameRow, onOpenRow }) {
  const t = useT();
  const [title, setTitle] = useState(database.title);
  const [view, setView] = useState(database.board ? 'board' : 'table');
  // null is closed, 'new' adds a property, and anything else is the id of the one being edited.
  const [editing, setEditing] = useState(null);
  const edited = database.properties.find((property) => property.id === editing);
  const change = (body) => { onUpdateProperty(body); setEditing(null); };
  const rows = database.rowIds.map((id) => notes.find((note) => note.id === id)).filter(Boolean);
  return <section className={embedded ? 'database-embedded' : 'database-view'}>
    {!embedded && <div className="db-topline">
      <span className="db-icon" aria-hidden="true"><Database size={22} /></span>
      <input className="page-title-input" aria-label={t('title')} value={title} maxLength={160} onChange={(event) => setTitle(event.target.value)}
        onBlur={() => { if (title.trim() && title !== database.title) onRename(title.trim()); }} />
    </div>}
    {database.board && <div className="segmented-control view-switch">
      {['board', 'table'].map((item) => <button key={item} type="button" className={view === item ? 'selected' : ''} aria-pressed={view === item} onClick={() => setView(item)}>{t(`view_${item}`)}</button>)}
    </div>}
    {view === 'board' ? <BoardView database={database} notes={notes} tasks={tasks} onAddRow={onAddRow} onUpdateRow={onUpdateRow} onSaveText={onSaveText} onOpenRow={onOpenRow} /> : <div className="table-scroll">
      <table className="db-table">
        <thead><tr>
          <th scope="col">{t('name')}</th>
          {database.properties.map((property) => <th scope="col" key={property.id}><button className="db-header-button" type="button" title={t('editProperty')} aria-label={t('editPropertyNamed', { name: property.name })} onClick={() => setEditing(property.id)}>{property.name}</button></th>)}
          <th className="db-add-column"><button className="icon-button" type="button" aria-label={t('addProperty')} title={t('addProperty')} onClick={() => setEditing('new')}><Plus size={15} /></button></th>
        </tr></thead>
        <tbody>
          {rows.map((row) => <tr key={row.id}>
            <th scope="row"><RowTitle key={row.title} row={row} t={t} onRename={(title) => onRenameRow(row.id, title)} onOpen={() => onOpenRow(row.id)} /></th>
            {database.properties.map((property) => <td key={property.id}>
              <Cell key={JSON.stringify(row.values?.[property.id] ?? null)} property={property} value={row.values?.[property.id]} notes={notes} rowId={row.id} t={t} onChange={(value) => onUpdateRow(row.id, { [property.id]: value })} />
            </td>)}
            <td />
          </tr>)}
        </tbody>
      </table>
      <button className="table-new-row" type="button" onClick={() => onAddRow()}><Plus size={15} /> {t('newRow')}</button>
    </div>}
    {(editing === 'new' || edited) && <PropertyDialog key={editing} property={edited} onClose={() => setEditing(null)}
      onSave={(property) => change({ property })} onRemove={(id) => change({ removePropertyId: id })} />}
  </section>;
}

/** The row's properties shown at the top of its page, as in Notion. */
export function RowProperties({ database, note, notes, onUpdateRow }) {
  const t = useT();
  return <dl className="row-properties">
    {database.properties.map((property) => <div key={property.id}>
      <dt>{property.name}</dt>
      <dd><Cell key={JSON.stringify(note.values?.[property.id] ?? null)} property={property} value={note.values?.[property.id]} notes={notes} rowId={note.id} t={t} onChange={(value) => onUpdateRow(note.id, { [property.id]: value })} /></dd>
    </div>)}
  </dl>;
}
