import { useEffect, useState } from 'react';
import { ArrowRight, Plus, Sparkles } from 'lucide-react';
import { useT } from './i18n.js';

async function getJson(path) {
  const response = await fetch(path);
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? 'The local request could not be completed.');
  return payload;
}

/** Load a read-only insight and reload when `version` changes. */
function useInsight(path, version) {
  const [state, setState] = useState({ data: null, error: '', path: null });
  useEffect(() => {
    // A new question clears the old answer; a refresh of the same question keeps it visible.
    setState((previous) => (previous.path === path ? previous : { data: null, error: '', path }));
    if (!path) return undefined;
    let cancelled = false;
    getJson(path)
      .then((data) => { if (!cancelled) setState({ data, error: '', path }); })
      .catch((error) => { if (!cancelled) setState({ data: null, error: error.message, path }); });
    return () => { cancelled = true; };
  }, [path, version]);
  return state;
}

export function useTypeName() {
  const t = useT();
  return (type) => t(`type_${type}`);
}

/** The exact Cypher a view ran, for people who want to see how Relate answered. */
export function CypherBox({ cypher }) {
  const t = useT();
  if (!cypher) return null;
  const text = typeof cypher === 'string' ? cypher : Object.entries(cypher).map(([name, query]) => `// ${name}\n${query}`).join('\n\n');
  return <details className="cypher-box"><summary>{t('showQuery')}</summary><pre><code>{text}</code></pre></details>;
}

export function ConnectionFinder({ note, notes, version }) {
  const t = useT();
  const typeName = useTypeName();
  const others = notes.filter((item) => item.id !== note.id);
  const [targetId, setTargetId] = useState('');
  const path = targetId ? `/api/notes/${encodeURIComponent(note.id)}/path?to=${encodeURIComponent(targetId)}` : null;
  const { data, error } = useInsight(path, version);
  if (!others.length) return null;
  return <section className="panel-section">
    <h3>{t('howConnected')}</h3>
    <select aria-label={t('chooseNote')} value={targetId} onChange={(event) => setTargetId(event.target.value)}>
      <option value="">{t('chooseNote')}</option>
      {others.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
    </select>
    {error && <p className="muted-copy" role="alert">{error}</p>}
    {data && (data.found
      ? <ol className="path-chain" aria-label={t('shortestConnection')}>{data.steps.map((step, index) => <li key={`${step.id}-${index}`}>
        {index > 0 && <small className="path-relation">{t(`rel_${data.relationships[index - 1]}`)}</small>}
        <span className="path-step"><b className="node-type">{typeName(step.type)}</b> {step.title}</span>
      </li>)}</ol>
      : <p className="muted-copy">{t('noConnection')}</p>)}
  </section>;
}

export function KnowledgeForm({ note, context, onAdded }) {
  const t = useT();
  const typeName = useTypeName();
  // Only decisions directly related to this note can be supported or validated from it.
  const decisions = (context?.items ?? []).filter((item) => item.type === 'Decision' && item.depth === 1);
  const [kind, setKind] = useState('Evidence');
  const [title, setTitle] = useState('');
  const [text, setText] = useState('');
  const [decisionId, setDecisionId] = useState('');
  const [message, setMessage] = useState('');
  const [pending, setPending] = useState(false);
  const needsDecision = kind === 'Check';

  async function submit(event) {
    event.preventDefault();
    if (pending) return;
    setPending(true);
    try {
      const response = await fetch(`/api/notes/${encodeURIComponent(note.id)}/knowledge`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind, title, text, ...(decisionId && kind !== 'Decision' ? { decisionId } : {}) }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(payload.error ?? t('addFailed'));
      setTitle('');
      setText('');
      setMessage(t('added', { kind: typeName(kind) }));
      onAdded?.();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setPending(false);
    }
  }

  return <form className="panel-section knowledge-form" onSubmit={submit}>
    <p className="panel-hint">{t('addHint')}</p>
    <div className="segmented-control" role="radiogroup" aria-label={t('kind')}>
      {['Evidence', 'Decision', 'Check'].map((item) => <button key={item} type="button" role="radio" aria-checked={kind === item} className={kind === item ? 'selected' : ''} onClick={() => setKind(item)}>{typeName(item)}</button>)}
    </div>
    <input aria-label={t('title')} value={title} maxLength={160} onChange={(event) => setTitle(event.target.value)} placeholder={t(`placeholder_${kind}`)} />
    <textarea aria-label={t(kind === 'Evidence' ? 'quote' : kind === 'Decision' ? 'summary' : 'result')} rows={2} value={text} maxLength={1200} onChange={(event) => setText(event.target.value)} placeholder={t(kind === 'Evidence' ? 'quote' : kind === 'Decision' ? 'summary' : 'result')} />
    {kind !== 'Decision' && <select aria-label={t('connectedDecision')} value={decisionId} onChange={(event) => setDecisionId(event.target.value)}>
      <option value="">{needsDecision ? t('decisionToValidate') : t('supportsOptional')}</option>
      {decisions.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
    </select>}
    <button className="primary-button" type="submit" disabled={pending || !title.trim() || (needsDecision && !decisionId)}><Plus size={14} /> {t('add')}</button>
    {message && <p className="muted-copy" role="status">{message}</p>}
  </form>;
}

export function NoteHistory({ note, version }) {
  const t = useT();
  const { data, error } = useInsight(`/api/notes/${encodeURIComponent(note.id)}/history`, version);
  if (error) return <p className="muted-copy" role="alert">{error}</p>;
  if (!data?.entries.length) return null;
  return <section className="panel-section">
    <h3>{t('reviewHistory')}</h3>
    <ul className="history-list">{data.entries.map((entry) => <li key={entry.id}>
      <span className={`status-tag status-${entry.decision === 'approved' ? 'succeeded' : 'blocked'}`}>{t(`status_${entry.decision}`)}</span>
      <div><strong>{entry.proposalTitle}</strong><small>{new Date(entry.createdAt).toLocaleString()}</small>
        {entry.reason && <small>{t('reason', { text: entry.reason })}</small>}</div>
    </li>)}</ul>
  </section>;
}

export function ImpactPreview({ noteId, version }) {
  const t = useT();
  const { data, error } = useInsight(`/api/notes/${encodeURIComponent(noteId)}/impact`, version);
  if (error) return <p className="muted-copy" role="alert">{error}</p>;
  if (!data || data.notes.length === 0) return null;
  return <div className="impact-preview">
    <strong>{t('impactTitle')}</strong>
    <ul>{data.notes.map((item) => <li key={item.id}>{item.title}</li>)}</ul>
  </div>;
}

const GAP_KEYS = ['decisionsWithoutEvidence', 'decisionsWithoutChecks', 'notesWithoutEvidence'];

export function gapCount(gaps) {
  return gaps ? GAP_KEYS.reduce((total, key) => total + gaps[key].length, 0) : 0;
}

/** Things that were decided or written without anything behind them yet. Only non-empty groups show. */
export function GapsView({ gaps, error, pending, notes, onAskAgent, onOpenNote }) {
  const t = useT();
  if (error) return <p className="muted-copy" role="alert">{error}</p>;
  if (!gaps) return <p className="muted-copy">{t('lookingForGaps')}</p>;
  const titles = new Map(notes.map((note) => [note.id, note.title]));
  const groups = GAP_KEYS.filter((key) => gaps[key].length > 0);
  return <section className="panel-section">
    <p className="panel-hint">{t('gapsHint')}</p>
    {groups.length === 0 ? <p className="muted-copy">{t('noGaps')}</p> : groups.map((key) => <div className="gap-group" key={key}>
      <h3>{t(`gap_${key}`)}</h3>
      <ul className="gap-list">{gaps[key].map((gap) => <li key={gap.id}>
        <div><strong>{gap.title}</strong>{gap.noteId && <button type="button" className="text-button" onClick={() => onOpenNote(gap.noteId)}>{titles.get(gap.noteId)} <ArrowRight size={12} /></button>}</div>
        <button type="button" className="secondary-button" disabled={pending || !gap.noteId} title={gap.noteId ? undefined : t('linkNoteFirst')} onClick={() => onAskAgent(key, gap.id)}><Sparkles size={14} /> {t('askAgent')}</button>
      </li>)}</ul>
    </div>)}
  </section>;
}
