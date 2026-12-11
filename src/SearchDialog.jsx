import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDownLeft, FileText, Network, Search, X } from 'lucide-react';
import { useT } from './i18n.js';
import { connectionText } from './NoteBody.jsx';

const plain = (text) => text.replace(/[#*_`>[\]]/g, '').replace(/\s+/g, ' ').trim();

function snippet(body, query) {
  const text = plain(body);
  const at = query ? text.toLowerCase().indexOf(query.toLowerCase()) : -1;
  if (at < 0) return text.slice(0, 90);
  const start = Math.max(0, at - 30);
  return `${start > 0 ? '…' : ''}${text.slice(start, at + query.length + 60)}`;
}

/** Pages whose title or text contains the query, title matches first. Runs on every keystroke. */
export function matchPages(notes, query) {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  return notes
    .map((note) => ({ note, rank: note.title.toLowerCase().includes(q) ? 0 : note.body.toLowerCase().includes(q) ? 1 : 2 }))
    .filter((item) => item.rank < 2)
    .sort((a, b) => a.rank - b.rank || a.note.title.localeCompare(b.note.title))
    .map((item) => item.note);
}

/**
 * Search in the middle of the screen, like notewii-cloud. Pages that contain the words show as
 * you type; below them, Relate adds pages connected to those matches through links, decisions
 * or evidence, with how they connect.
 */
export function SearchDialog({ api, notes, version, onOpenNote, onClose }) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [connected, setConnected] = useState([]);
  const inputRef = useRef(null);
  useEffect(() => { inputRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const direct = useMemo(() => matchPages(notes, query), [notes, query]);
  useEffect(() => {
    if (!query.trim()) { setConnected([]); return undefined; }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      api(`/api/context?query=${encodeURIComponent(query.trim())}`)
        .then((result) => { if (!cancelled) setConnected(result.items); })
        .catch(() => { if (!cancelled) setConnected([]); });
    }, 120);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [api, query, version]);

  const byId = new Map(notes.map((note) => [note.id, note]));
  const directIds = new Set(direct.map((note) => note.id));
  const seen = new Set();
  const related = connected.filter((item) => item.type === 'Note' && byId.has(item.id) && !directIds.has(item.id) && !seen.has(item.id) && seen.add(item.id));
  const recent = query.trim() ? [] : notes.slice(0, 6);
  const rows = [
    ...(query.trim() ? direct : recent).slice(0, 8).map((note) => ({ note, detail: snippet(note.body, query.trim()), via: false })),
    ...related.slice(0, 6).map((item) => ({ note: byId.get(item.id), detail: t('connectedVia', { title: item.sourceTitle, how: connectionText(item, t) }), via: true })),
  ];
  const firstRelated = rows.findIndex((row) => row.via);

  function keyDown(event) {
    const count = Math.max(rows.length, 1);
    if (event.key === 'ArrowDown') { event.preventDefault(); setActive((value) => (value + 1) % count); }
    if (event.key === 'ArrowUp') { event.preventDefault(); setActive((value) => (value - 1 + count) % count); }
    if (event.key === 'Enter' && !event.nativeEvent.isComposing && rows[active]) onOpenNote(rows[active].note.id);
  }

  return <div className="dialog-scrim" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="search-dialog" role="dialog" aria-modal="true" aria-label={t('search')}>
      <div className="search-input-row"><Search size={18} />
        <input ref={inputRef} value={query} aria-label={t('search')} placeholder={t('searchPages')} onKeyDown={keyDown}
          onChange={(event) => { setQuery(event.target.value); setActive(0); }} />
        <kbd>ESC</kbd><button type="button" className="icon-button" onClick={onClose} aria-label={t('close')}><X size={16} /></button>
      </div>
      <div className="search-results" role="listbox" aria-label={t('search')}>
        {!query.trim() && rows.length > 0 && <p className="search-section-label">{t('recentPages')}</p>}
        {query.trim() && rows.length === 0 && <div className="search-empty">{t('noMatch')}</div>}
        {rows.map((row, index) => <div key={`${row.via}-${row.note.id}`}>
          {index === firstRelated && <p className="search-section-label">{t('connectedPages')}</p>}
          <button type="button" role="option" aria-selected={index === active} className={index === active ? 'search-result search-result-active' : 'search-result'}
            onMouseEnter={() => setActive(index)} onClick={() => onOpenNote(row.note.id)}>
            <span className="search-result-icon">{row.via ? <Network size={15} /> : <FileText size={15} />}</span>
            <span><strong>{row.note.title || t('untitled')}</strong><small>{row.detail}</small></span><ArrowDownLeft size={14} />
          </button>
        </div>)}
      </div>
      <div className="search-footer"><span><kbd>↑</kbd><kbd>↓</kbd> {t('toNavigate')}</span><span><kbd>↵</kbd> {t('toOpen')}</span><span>{t('searchLocal')}</span></div>
    </section>
  </div>;
}
