import { useEffect, useRef, useState } from 'react';
import { Network, Search, X } from 'lucide-react';
import { useT } from './i18n.js';
import { NoteGraph } from './NoteGraph.jsx';
import { ConnectionFinder, CypherBox, GapsView, KnowledgeForm, gapCount, useTypeName } from './Insights.jsx';

function RelatedList({ items, onOpenNote }) {
  const t = useT();
  const typeName = useTypeName();
  if (!items) return <p className="muted-copy">{t('contextLoading')}</p>;
  if (!items.length) return <p className="muted-copy">{t('noConnectionsYet')}</p>;
  return <ul className="related-list">{items.slice(0, 12).map((item, index) => <li key={`${item.id}-${index}`}>
    <span className="node-type">{typeName(item.type)}</span>
    {item.type === 'Note' ? <button className="related-title" type="button" onClick={() => onOpenNote(item.id)}>{item.title}</button> : <span className="related-title">{item.title}</span>}
    <small>{item.relationPath.map((type) => t(`rel_${type}`)).join(' › ')}</small>
  </li>)}</ul>;
}

function GraphSearch({ api, version, onOpenNote }) {
  const t = useT();
  const [query, setQuery] = useState('');
  const [items, setItems] = useState([]);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!query.trim()) { setItems([]); return undefined; }
    let cancelled = false;
    const timer = window.setTimeout(() => {
      api(`/api/context?query=${encodeURIComponent(query)}`)
        .then((result) => { if (!cancelled) { setItems(result.items); setError(''); } })
        .catch((requestError) => { if (!cancelled) { setItems([]); setError(t('searchFailed', { error: requestError.message })); } });
    }, 160);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [api, query, version, t]);
  return <section className="panel-section">
    <label className="context-search"><Search size={16} /><input aria-label={t('searchGraphLabel')} value={query} autoFocus onChange={(event) => setQuery(event.target.value)} placeholder={t('searchPlaceholder')} /></label>
    {error ? <p className="muted-copy" role="alert">{error}</p>
      : !query.trim() ? <p className="muted-copy">{t('typeAWord')}</p>
        : !items.length ? <p className="muted-copy">{t('noMatch')}</p>
          : <RelatedList items={items.slice(0, 8)} onOpenNote={onOpenNote} />}
  </section>;
}

/**
 * Everything Relate can tell about the open note, in one drawer like notewii-cloud's Relate panel.
 * Views: what is connected, search, gaps with nothing behind them, and adding evidence.
 */
export function RelatePanel({ initialView = 'related', api, note, notes, noteContext, gaps, gapsError, gapPending, version, onAskAgent, onOpenNote, onAdded, onClose }) {
  const t = useT();
  const [view, setView] = useState(initialView);
  const closeButton = useRef(null);
  useEffect(() => {
    closeButton.current?.focus();
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  const context = noteContext && note && noteContext.note.id === note.id ? noteContext : null;
  const related = context ? context.items.filter((item) => item.type !== 'Workspace') : null;
  const views = [['related', t('relatedNotes'), related?.length], ['search', t('search')], ['gaps', t('gaps'), gapCount(gaps) || null], ['add', t('addEvidence')]];
  return <div className="relate-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="relate-panel" role="dialog" aria-modal="true" aria-labelledby="relate-title">
      <header className="relate-header">
        <span className="relate-icon"><Network size={17} /></span>
        <div><strong id="relate-title">{view === 'search' ? t('search') : t('findRelated')}</strong><small>{view === 'search' ? t('searchHint') : note?.title ?? ''}</small></div>
        <button ref={closeButton} type="button" className="icon-button" aria-label={t('close')} onClick={onClose}><X size={17} /></button>
      </header>
      <nav className="relate-filters" aria-label={t('findRelated')}>
        {views.map(([id, label, count]) => <button key={id} type="button" className={view === id ? 'relate-filter selected' : 'relate-filter'} aria-pressed={view === id} disabled={!note && id !== 'search' && id !== 'gaps'} onClick={() => setView(id)}>
          {label}{count ? <span>{count}</span> : null}
        </button>)}
      </nav>
      <div className="relate-results" aria-live="polite">
        {view === 'related' && note && <>
          <NoteGraph context={context} onOpenNote={onOpenNote} />
          <RelatedList items={related} onOpenNote={onOpenNote} />
          <ConnectionFinder key={note.id} note={note} notes={notes} version={version} />
        </>}
        {view === 'search' && <GraphSearch api={api} version={version} onOpenNote={onOpenNote} />}
        {view === 'gaps' && <GapsView gaps={gaps} error={gapsError} pending={gapPending} notes={notes} onAskAgent={onAskAgent} onOpenNote={onOpenNote} />}
        {view === 'add' && note && <KnowledgeForm key={note.id} note={note} context={context} onAdded={onAdded} />}
      </div>
      <footer className="relate-footer">
        {view === 'related' && <CypherBox cypher={context?.cypher} />}
        {view === 'gaps' && <CypherBox cypher={gaps?.cypher} />}
        <span>{t('relateFooter')}</span>
      </footer>
    </section>
  </div>;
}
