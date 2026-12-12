import { useEffect, useRef, useState } from 'react';
import { ArrowUpRight, LoaderCircle, Plus, X } from 'lucide-react';
import { BodyEditor } from './NoteBody.jsx';
import { useT } from './i18n.js';

const CARD = 'text/notewii-card';
const plain = (text) => text.replace(/[#*_`>[\]]/g, '').replace(/\s+/g, ' ').trim();

/** A card's details, or with no `card` the form for a new one. Edits are saved when the dialog closes or loses focus. */
function CardDialog({ card = null, column, columns, task, notes, onAdd, onMove, onSaveText, onOpenPage, onOpenNote, onClose }) {
  const t = useT();
  const dialogRef = useRef(null);
  const [draft, setDraft] = useState(null);
  const [status, setStatus] = useState(column ?? '');
  useEffect(() => { dialogRef.current?.showModal(); }, []);
  useEffect(() => { setStatus(column ?? ''); }, [column]);
  const shown = draft ?? { title: card?.title ?? '', body: card?.body ?? '' };
  const edit = (patch) => setDraft({ ...shown, ...patch });

  function save() {
    if (!card || !draft) return;
    if (draft.title.trim() && (draft.title !== card.title || draft.body !== card.body)) onSaveText(card.id, { title: draft.title.trim(), body: draft.body });
    setDraft(null);
  }
  function submit(event) {
    event.preventDefault();
    if (!card) onAdd({ title: shown.title.trim(), body: shown.body, status });
    dialogRef.current?.close();
  }

  return <dialog ref={dialogRef} className="property-dialog card-dialog" aria-label={card ? card.title : t('newCard')} onClose={() => { save(); onClose(); }}
    onMouseDown={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
    <form onSubmit={submit} onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) save(); }}>
      <header><input className="card-title-input" aria-label={t('title')} placeholder={t('cardTitle')} value={shown.title} maxLength={160} autoFocus={!card} onChange={(event) => edit({ title: event.target.value })} />
        <button className="icon-button" type="button" aria-label={t('close')} onClick={() => dialogRef.current?.close()}><X size={17} /></button></header>
      <label className="card-field"><span>{t('cardColumn')}</span><select value={status} onChange={(event) => { setStatus(event.target.value); if (card) onMove(card.id, event.target.value); }}>
        {!columns.includes(status) && <option value={status}>—</option>}
        {columns.map((item) => <option key={item} value={item}>{item}</option>)}
      </select></label>
      {task && <div className="card-work"><p><strong>{t('cardWork')}</strong> <span className={`status-tag status-${task.status.replaceAll('_', '-')}`}>{t(`status_${task.status}`)}</span></p>
        {task.result && <p>{task.result}</p>}</div>}
      <div className="card-body">
        {card ? <BodyEditor key={card.id} body={shown.body} notes={notes} label={t('noteBody')} placeholder={t('cardDetails')} editHint={t('clickToEdit')} onChange={(body) => edit({ body })} onOpenNote={onOpenNote} />
          : <textarea aria-label={t('cardDetails')} placeholder={t('cardDetails')} rows={5} maxLength={6000} value={shown.body} onChange={(event) => edit({ body: event.target.value })} />}
      </div>
      <div className="dialog-actions">
        {card ? <button className="secondary-button" type="button" onClick={() => { save(); onOpenPage(card.id); }}><ArrowUpRight size={15} /> {t('openAsPage')}</button>
          : <button className="primary-button" type="submit" disabled={!shown.title.trim()}>{t('add')}</button>}
      </div>
    </form>
  </dialog>;
}

/** A board database as columns of cards. Drag a card to another column, or change its column in its details. */
export function BoardView({ database, notes, tasks, onAddRow, onUpdateRow, onSaveText, onOpenRow }) {
  const t = useT();
  const { propertyId } = database.board;
  const columns = database.properties.find((property) => property.id === propertyId)?.options ?? [];
  const cards = database.rowIds.map((id) => notes.find((note) => note.id === id)).filter(Boolean);
  const [openCard, setOpenCard] = useState(null);
  const [adding, setAdding] = useState(null);
  const [over, setOver] = useState(null);
  const columnOf = (card) => (columns.includes(card.values?.[propertyId]) ? card.values[propertyId] : null);
  // Tasks arrive newest first, so this is the latest one about the card.
  const taskOf = (card) => tasks.find((task) => task.pageId === card.id);
  const move = (id, column) => onUpdateRow(id, { [propertyId]: column });
  const card = cards.find((item) => item.id === openCard);
  const loose = cards.filter((item) => columnOf(item) === null);

  function drop(event, column) {
    event.preventDefault();
    setOver(null);
    const id = event.dataTransfer.getData(CARD);
    const moving = cards.find((item) => item.id === id);
    if (moving && columnOf(moving) !== column) move(id, column);
  }
  const renderCard = (item) => {
    const working = taskOf(item)?.status === 'in_progress';
    const detail = plain(item.body ?? '');
    return <li key={item.id}><button className="board-card" type="button" aria-haspopup="dialog" draggable onDragStart={(event) => { event.dataTransfer.setData(CARD, item.id); event.dataTransfer.effectAllowed = 'move'; }} onClick={() => setOpenCard(item.id)}>
      <strong>{item.title || t('untitled')}</strong>{detail && <small>{detail.slice(0, 90)}</small>}
      {working && <span className="board-working"><LoaderCircle className="spin" size={13} /> {t('working')}</span>}
    </button></li>;
  };

  return <>
    <div className="board" role="group" aria-label={database.title}>
      {loose.length > 0 && <section className="board-column"><h3>{t('noColumn')} <span>{loose.length}</span></h3><ul>{loose.map(renderCard)}</ul></section>}
      {columns.map((column) => {
        const list = cards.filter((item) => columnOf(item) === column);
        return <section key={column} className={`board-column${over === column ? ' board-column-over' : ''}`} aria-label={column}
          onDragOver={(event) => { if (!event.dataTransfer.types.includes(CARD)) return; event.preventDefault(); setOver(column); }}
          onDragLeave={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setOver(null); }} onDrop={(event) => drop(event, column)}>
          <h3>{column} <span>{list.length}</span></h3>
          <ul>{list.map(renderCard)}</ul>
          <button className="board-add" type="button" aria-haspopup="dialog" onClick={() => setAdding(column)}><Plus size={15} /> {t('newCard')}</button>
        </section>;
      })}
    </div>
    {card && <CardDialog key={card.id} card={card} column={columnOf(card)} columns={columns} task={taskOf(card)} notes={notes} onMove={move} onSaveText={onSaveText} onOpenPage={onOpenRow} onOpenNote={onOpenRow} onClose={() => setOpenCard(null)} />}
    {adding && <CardDialog key="new" column={adding} columns={columns} notes={notes} onAdd={({ title, body, status }) => onAddRow({ title, body, values: { [propertyId]: status } })} onClose={() => setAdding(null)} />}
  </>;
}
