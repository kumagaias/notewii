import { useState } from 'react';
import { ArrowUpRight, Plus, Table2, X } from 'lucide-react';
import { useT } from './i18n.js';

const KINDS = ['text', 'select', 'date', 'checkbox', 'relation'];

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

function PropertyEditor({ database, onSave, onClose, t }) {
  const [name, setName] = useState('');
  const [kind, setKind] = useState('text');
  const [options, setOptions] = useState('');
  function add(event) {
    event.preventDefault();
    const id = `p${Date.now().toString(36)}`;
    const property = { id, name: name.trim(), kind, ...(kind === 'select' ? { options: options.split(',').map((item) => item.trim()).filter(Boolean) } : {}) };
    onSave([...database.properties, property]);
    setName(''); setOptions('');
  }
  return <form className="db-property-form" onSubmit={add}>
    <input aria-label={t('propertyName')} placeholder={t('propertyName')} value={name} maxLength={60} onChange={(event) => setName(event.target.value)} autoFocus />
    <select aria-label={t('propertyKind')} value={kind} onChange={(event) => setKind(event.target.value)}>
      {KINDS.map((item) => <option key={item} value={item}>{t(`kind_${item}`)}</option>)}
    </select>
    {kind === 'select' && <input aria-label={t('selectOptions')} placeholder={t('selectOptions')} value={options} onChange={(event) => setOptions(event.target.value)} />}
    <button className="primary-button" type="submit" disabled={!name.trim()}>{t('add')}</button>
    <button className="icon-button" type="button" aria-label={t('cancel')} onClick={onClose}><X size={16} /></button>
  </form>;
}

/** A Notion-style table. Rows are notes; the title opens the row as a page. */
export function DatabaseView({ database, notes, onRename, onUpdateProperties, onAddRow, onUpdateRow, onRenameRow, onOpenRow }) {
  const t = useT();
  const [title, setTitle] = useState(database.title);
  const [editingProperties, setEditingProperties] = useState(false);
  const rows = database.rowIds.map((id) => notes.find((note) => note.id === id)).filter(Boolean);
  return <section className="database-view">
    <div className="db-topline">
      <span className="db-icon" aria-hidden="true"><Table2 size={22} /></span>
      <input className="page-title-input" aria-label={t('title')} value={title} maxLength={160} onChange={(event) => setTitle(event.target.value)}
        onBlur={() => { if (title.trim() && title !== database.title) onRename(title.trim()); }} />
    </div>
    <div className="table-scroll">
      <table className="db-table">
        <thead><tr>
          <th scope="col">{t('name')}</th>
          {database.properties.map((property) => <th scope="col" key={property.id}>{property.name}</th>)}
          <th className="db-add-column"><button className="icon-button" type="button" aria-label={t('addProperty')} title={t('addProperty')} onClick={() => setEditingProperties(true)}><Plus size={15} /></button></th>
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
      <button className="table-new-row" type="button" onClick={onAddRow}><Plus size={15} /> {t('newRow')}</button>
    </div>
    {editingProperties && <PropertyEditor database={database} t={t} onClose={() => setEditingProperties(false)} onSave={(properties) => { onUpdateProperties(properties); setEditingProperties(false); }} />}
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
