import { useEffect, useState } from 'react';
import { ArrowRight, Code2, GitBranch, History, Plus, Route, SearchX, Sparkles } from 'lucide-react';
import { typeName } from './NoteGraph.jsx';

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

function relationText(type) {
  return type.toLowerCase().replaceAll('_', ' ');
}

/** The exact Cypher an insight ran, shown on demand. */
export function CypherBox({ cypher, label = 'Relate query' }) {
  if (!cypher) return null;
  const text = typeof cypher === 'string' ? cypher : Object.entries(cypher).map(([name, query]) => `// ${name}\n${query}`).join('\n\n');
  return <details className="cypher-box"><summary><Code2 size={13} /> {label}</summary><pre><code>{text}</code></pre></details>;
}

export function ConnectionFinder({ note, notes, version }) {
  const others = notes.filter((item) => item.id !== note.id);
  const [targetId, setTargetId] = useState('');
  const path = targetId ? `/api/notes/${encodeURIComponent(note.id)}/path?to=${encodeURIComponent(targetId)}` : null;
  const { data, error } = useInsight(path, version);
  if (!others.length) return null;
  return <section className="insight-card">
    <div className="insight-head"><Route size={16} /><strong>How is this connected to…</strong></div>
    <select aria-label="Choose another note" value={targetId} onChange={(event) => setTargetId(event.target.value)}>
      <option value="">Choose another note</option>
      {others.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
    </select>
    {error && <p className="muted-copy" role="alert">{error}</p>}
    {data && (data.found
      ? <ol className="path-chain" aria-label="Shortest connection">{data.steps.map((step, index) => <li key={`${step.id}-${index}`}>
        {index > 0 && <small className="path-relation">{relationText(data.relationships[index - 1])} <ArrowRight size={11} /></small>}
        <span className="path-step"><b className="node-type">{typeName(step.type)}</b> {step.title}</span>
      </li>)}</ol>
      : <p className="muted-copy"><SearchX size={14} /> No connection within six relationships. The shared workspace does not count.</p>)}
    <CypherBox cypher={data?.cypher} />
  </section>;
}

export function KnowledgeForm({ note, context, onAdded }) {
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
      if (!response.ok) throw new Error(payload.error ?? 'The item could not be added.');
      setTitle('');
      setText('');
      setMessage(`${kind} added to the graph.`);
      onAdded?.();
    } catch (error) {
      setMessage(error.message);
    } finally {
      setPending(false);
    }
  }

  return <section className="insight-card">
    <div className="insight-head"><Plus size={16} /><strong>Add to this note's graph</strong></div>
    <form className="knowledge-form" onSubmit={submit}>
      <div className="knowledge-row">
        <select aria-label="Kind" value={kind} onChange={(event) => setKind(event.target.value)}>
          <option value="Evidence">Evidence</option><option value="Decision">Decision</option><option value="Check">Check</option>
        </select>
        <input aria-label="Title" value={title} maxLength={160} onChange={(event) => setTitle(event.target.value)} placeholder={kind === 'Evidence' ? 'Interview 07: pricing call' : kind === 'Decision' ? 'Price per workspace' : 'Pricing page test'} />
      </div>
      <input aria-label={kind === 'Evidence' ? 'Quote' : kind === 'Decision' ? 'Summary' : 'Result'} value={text} maxLength={1200} onChange={(event) => setText(event.target.value)} placeholder={kind === 'Evidence' ? 'Quote or source' : kind === 'Decision' ? 'Summary' : 'Result, e.g. passed'} />
      {kind !== 'Decision' && <select aria-label="Connected decision" value={decisionId} onChange={(event) => setDecisionId(event.target.value)}>
        <option value="">{needsDecision ? 'Choose the decision it validates' : 'Supports a decision (optional)'}</option>
        {decisions.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select>}
      <button className="secondary-button" type="submit" disabled={pending || !title.trim() || (needsDecision && !decisionId)}><Plus size={14} /> Add {kind.toLowerCase()}</button>
      {message && <p className="muted-copy" role="status">{message}</p>}
    </form>
  </section>;
}

export function NoteHistory({ note, version }) {
  const { data, error } = useInsight(`/api/notes/${encodeURIComponent(note.id)}/history`, version);
  if (error) return <p className="muted-copy" role="alert">{error}</p>;
  if (!data?.entries.length) return null;
  return <section className="insight-card">
    <div className="insight-head"><History size={16} /><strong>Review history</strong></div>
    <ul className="history-list">{data.entries.map((entry) => <li key={entry.id}>
      <span className={`status-tag status-${entry.decision === 'approved' ? 'succeeded' : 'blocked'}`}>{entry.decision}</span>
      <div><strong>{entry.proposalTitle}</strong><small>{entry.author ?? 'Agent'} · {new Date(entry.createdAt).toLocaleString()}</small>
        {entry.citations.length > 0 && <small>Cited: {entry.citations.join(', ')}</small>}
        {entry.reason && <small>Reason: {entry.reason}</small>}</div>
    </li>)}</ul>
    <CypherBox cypher={data.cypher} />
  </section>;
}

export function ImpactPreview({ noteId, version }) {
  const { data, error } = useInsight(`/api/notes/${encodeURIComponent(noteId)}/impact`, version);
  if (error) return <p className="muted-copy" role="alert">{error}</p>;
  if (!data) return null;
  return <div className="impact-preview">
    <strong><GitBranch size={14} /> If you approve, check these related notes</strong>
    {data.notes.length === 0 ? <p className="muted-copy">No other note shares this note's decisions, evidence or links.</p>
      : <ul>{data.notes.map((item) => <li key={item.id}><span className="citation-title">{item.title}</span>
        <small>{item.via.length ? `via ${item.via.map((step) => `${typeName(step.type)} “${step.title}”`).join(' → ')}` : 'linked directly'}</small></li>)}</ul>}
    <CypherBox cypher={data.cypher} />
  </div>;
}

const GAP_SECTIONS = [
  ['decisionsWithoutEvidence', 'Decisions without evidence', 'Nothing in the graph SUPPORTS these decisions.'],
  ['decisionsWithoutChecks', 'Decisions without a check', 'No check VALIDATES these decisions.'],
  ['notesWithoutEvidence', 'Notes without evidence', 'No evidence within two relationships.'],
];

export function gapCount(gaps) {
  return gaps ? GAP_SECTIONS.reduce((total, [key]) => total + gaps[key].length, 0) : 0;
}

export function GapsView({ gaps, error, pending, notes, onAskAgent, onOpenNote }) {
  if (error) return <p className="muted-copy" role="alert">{error}</p>;
  if (!gaps) return <p className="muted-copy">Looking for gaps…</p>;
  const titles = new Map(notes.map((note) => [note.id, note.title]));
  return <>
    {GAP_SECTIONS.map(([key, heading, explanation]) => <section className="insight-card gap-section" key={key}>
      <div className="insight-head"><SearchX size={16} /><strong>{heading}</strong><span className="graph-count">{gaps[key].length}</span></div>
      <p className="muted-copy">{explanation}</p>
      {gaps[key].length === 0 ? <p className="muted-copy">None. 🎉</p> : <ul className="gap-list">{gaps[key].map((gap) => <li key={gap.id}>
        <div><strong>{gap.title}</strong>{gap.noteId && <button type="button" className="text-button" onClick={() => onOpenNote(gap.noteId)}>Open “{titles.get(gap.noteId)}”</button>}</div>
        <button type="button" className="secondary-button" disabled={pending || !gap.noteId} title={gap.noteId ? undefined : 'Link a note to this decision first'} onClick={() => onAskAgent(key, gap.id)}><Sparkles size={14} /> Ask agent</button>
      </li>)}</ul>}
    </section>)}
    <CypherBox cypher={gaps.cypher} label="Relate queries for these gaps" />
  </>;
}
