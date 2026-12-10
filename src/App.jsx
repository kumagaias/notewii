import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight, Check, ChevronDown, CircleDot, Clock3, Copy, FileText,
  History, Network, PanelLeftClose, PanelLeftOpen, Pencil, Plus, Save,
  Search, SearchX, ShieldCheck, Sparkles, Wifi, WifiOff, X,
} from 'lucide-react';
import { NoteBody } from './NoteBody.jsx';
import { NoteGraph, typeName } from './NoteGraph.jsx';
import { ProposalCard } from './ProposalCard.jsx';
import { ConnectionFinder, CypherBox, GapsView, KnowledgeForm, NoteHistory, gapCount } from './Insights.jsx';

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { 'content-type': 'application/json', ...options.headers },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}),
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(payload.error ?? 'The local request could not be completed.');
  return payload;
}

function timeAgo(value) {
  if (!value) return 'Waiting for your local agent';
  const seconds = Math.max(0, Math.round((Date.now() - new Date(value).getTime()) / 1000));
  return seconds < 60 ? 'Active just now' : `Last active ${Math.floor(seconds / 60)}m ago`;
}

export default function App() {
  const [snapshot, setSnapshot] = useState(null);
  const [activeNoteId, setActiveNoteId] = useState(() => {
    try { return window.localStorage.getItem('notewii.activeNoteId'); } catch { return null; }
  });
  const [isEditing, setIsEditing] = useState(false);
  const [editTitle, setEditTitle] = useState('');
  const [editBody, setEditBody] = useState('');
  const [activeView, setActiveView] = useState('notes');
  const [collapsed, setCollapsed] = useState(false);
  const [isNewNote, setIsNewNote] = useState(false);
  const [taskText, setTaskText] = useState('Connect the offline capture note to the evidence and tests that support it.');
  const [searchText, setSearchText] = useState('offline capture');
  const [context, setContext] = useState([]);
  const [contextError, setContextError] = useState('');
  const [searching, setSearching] = useState(false);
  const [noteContext, setNoteContext] = useState(null);
  const [noteContextError, setNoteContextError] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');

  const refresh = useCallback(async () => {
    try {
      const next = await api('/api/snapshot');
      setSnapshot(next);
      setActiveNoteId((current) => {
        if (current && next.notes.some((note) => note.id === current)) return current;
        let saved = null;
        try { saved = window.localStorage.getItem('notewii.activeNoteId'); } catch { /* Storage can be disabled by the browser. */ }
        return next.notes.some((note) => note.id === saved) ? saved : next.notes[0]?.id ?? null;
      });
      setError('');
    } catch {
      setError('The local workspace could not be loaded. Start the app again to reconnect.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeNoteId) return;
    try { window.localStorage.setItem('notewii.activeNoteId', activeNoteId); } catch { /* The workspace still works without selection persistence. */ }
  }, [activeNoteId]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const activeNote = useMemo(
    () => snapshot?.notes.find((note) => note.id === activeNoteId) ?? snapshot?.notes[0],
    [snapshot, activeNoteId],
  );
  // Changes when a node or relationship is added or removed, or a note's text changes; insight panels reload on it.
  const graphVersion = snapshot ? `${snapshot.graph.counts.nodes}:${snapshot.graph.counts.relationships}:${textHash(snapshot.notes)}` : '';
  const pending = snapshot?.proposals.filter((proposal) => proposal.status === 'pending') ?? [];
  const latestTask = snapshot?.tasks[0];
  const agentConnected = snapshot?.agent.lastSeenAt && Date.now() - new Date(snapshot.agent.lastSeenAt).getTime() < 60_000;

  useEffect(() => {
    if (!searchText.trim()) {
      setContext([]);
      return undefined;
    }
    let cancelled = false;
    setSearching(true);
    const timer = window.setTimeout(async () => {
      try {
        const result = await api(`/api/context?query=${encodeURIComponent(searchText)}`);
        if (!cancelled) {
          setContext(result.items);
          setContextError('');
        }
      } catch (requestError) {
        if (!cancelled) {
          setContext([]);
          setContextError(`Search failed: ${requestError.message}`);
        }
      } finally {
        if (!cancelled) setSearching(false);
      }
    }, 160);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchText, graphVersion]);

  // Refetch the neighbourhood when the note or the graph changes, not on every poll.
  const activeNoteKey = activeNote ? `${activeNote.id}\0${activeNote.title}\0${activeNote.body}` : '';
  useEffect(() => {
    if (!activeNote) {
      setNoteContext(null);
      return undefined;
    }
    let cancelled = false;
    api(`/api/notes/${encodeURIComponent(activeNote.id)}/context`)
      .then((result) => {
        if (cancelled) return;
        setNoteContext(result);
        setNoteContextError('');
      })
      .catch((requestError) => {
        if (!cancelled) setNoteContextError(`Connected context is unavailable: ${requestError.message}`);
      });
    return () => { cancelled = true; };
    // activeNoteKey and graphVersion capture every input that changes the neighbourhood.
  }, [activeNoteKey, graphVersion]);

  const [gaps, setGaps] = useState(null);
  const [gapsError, setGapsError] = useState('');
  useEffect(() => {
    if (!graphVersion) return undefined;
    let cancelled = false;
    api('/api/gaps')
      .then((result) => { if (!cancelled) { setGaps(result); setGapsError(''); } })
      .catch((requestError) => { if (!cancelled) setGapsError(`Gaps are unavailable: ${requestError.message}`); });
    return () => { cancelled = true; };
  }, [graphVersion]);

  const [gapPending, setGapPending] = useState(false);
  async function askAgentForGap(gap, targetId) {
    if (gapPending) return;
    setGapPending(true);
    try {
      await api('/api/gaps/tasks', { method: 'POST', body: { gap, targetId } });
      await refresh();
      showToast('Gap added to the local agent queue.');
    } catch (requestError) {
      showToast(requestError.message);
    } finally {
      setGapPending(false);
    }
  }

  function openNote(noteId) {
    setActiveNoteId(noteId);
    setActiveView('notes');
    setIsEditing(false);
  }

  function showToast(message) {
    setToast(message);
    window.setTimeout(() => setToast(''), 2400);
  }

  async function copyText(value, message) {
    try {
      await navigator.clipboard.writeText(value);
      showToast(message);
    } catch {
      showToast('Clipboard access is unavailable in this browser.');
    }
  }

  async function queueTask(event) {
    event.preventDefault();
    if (!activeNote || !taskText.trim()) return;
    try {
      await api('/api/tasks', {
        method: 'POST',
        body: { title: taskText.trim().slice(0, 160), prompt: taskText.trim(), noteId: activeNote.id },
      });
      await refresh();
      showToast('Task added to the local agent queue.');
    } catch (requestError) {
      showToast(requestError.message);
    }
  }

  async function addNote() {
    setActiveView('notes');
    setEditTitle('Untitled note');
    setEditBody('');
    setIsNewNote(true);
    setIsEditing(true);
  }

  function beginEditing() {
    if (!activeNote) return;
    setEditTitle(activeNote.title);
    setEditBody(activeNote.body);
    setIsEditing(true);
  }

  async function saveNote(event) {
    event.preventDefault();
    if (!isNewNote && !activeNote) return;
    try {
      const saved = isNewNote
        ? await api('/api/notes', { method: 'POST', body: { title: editTitle, body: editBody } })
        : await api(`/api/notes/${encodeURIComponent(activeNote.id)}`, { method: 'PATCH', body: { title: editTitle, body: editBody } });
      setActiveNoteId(saved.note.id);
      setIsNewNote(false);
      setIsEditing(false);
      await refresh();
      showToast('Note saved on this device.');
    } catch (requestError) {
      showToast(requestError.message);
    }
  }

  async function decide(proposal, decision) {
    try {
      await api(`/api/proposals/${encodeURIComponent(proposal.id)}/${decision}`, {
        method: 'POST', body: decision === 'reject' ? { reason: 'Rejected in the review sidebar.' } : {},
      });
      await refresh();
      showToast(decision === 'approve' ? 'Approved note update saved locally.' : 'Proposal rejected. The note was not changed.');
    } catch (requestError) {
      showToast(requestError.message);
    }
  }

  const setupCommand = 'codex mcp add notewii-local -- node "$PWD/server/mcp-stdio.mjs"';
  const handoffPrompt = 'Use the Notewii Local MCP tools. Get the next queued task; it includes the note\'s connected Relate context. Use get_note_context if you need more. Propose a note update that cites the ids of the decisions, evidence or checks that support it (citedNodeIds), explain the rationale, and record the outcome. Do not edit the note directly; leave the final change pending for human approval in Notewii.';

  return (
    <div className="app-shell">
      <aside className={`sidebar ${collapsed ? 'sidebar-collapsed' : ''}`}>
        <div className="sidebar-brand">
          <img className="sidebar-logo" src="/favicon.svg" alt="Notewii" />
          {!collapsed && <button className="workspace-name" type="button" onClick={() => setCollapsed(false)}>Personal <ChevronDown size={15} /></button>}
          <button className="icon-button sidebar-collapse" type="button" aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => setCollapsed(!collapsed)}>
            {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
        </div>
        {!collapsed && <>
          <div className="sidebar-search"><Search size={16} /><span>Search notes</span><kbd>⌘ K</kbd></div>
          <nav className="sidebar-nav" aria-label="Workspace">
            <button className={activeView === 'notes' ? 'nav-item nav-item-active' : 'nav-item'} type="button" onClick={() => setActiveView('notes')}><FileText size={17} /><span>Notes</span></button>
            <button className={activeView === 'activity' ? 'nav-item nav-item-active' : 'nav-item'} type="button" onClick={() => setActiveView('activity')}><History size={17} /><span>Agent activity</span></button>
            <button className={activeView === 'review' ? 'nav-item nav-item-active' : 'nav-item'} type="button" onClick={() => setActiveView('review')}><ShieldCheck size={17} /><span>Needs your approval</span>{pending.length > 0 && <b className="badge">{pending.length}</b>}</button>
            <button className={activeView === 'gaps' ? 'nav-item nav-item-active' : 'nav-item'} type="button" onClick={() => setActiveView('gaps')}><SearchX size={17} /><span>Evidence gaps</span>{gapCount(gaps) > 0 && <b className="badge badge-muted">{gapCount(gaps)}</b>}</button>
          </nav>
          <div className="sidebar-section-head"><span>PAGES</span><button className="icon-button small-icon" type="button" aria-label="Create a local note" onClick={() => void addNote()}><Plus size={15} /></button></div>
          <div className="page-tree">
            {snapshot?.notes.map((note) => <button key={note.id} type="button" className={`page-row ${activeNote?.id === note.id && activeView === 'notes' ? 'page-row-active' : ''}`} onClick={() => openNote(note.id)}>
              <span className="page-icon">✳</span><span className="page-name">{note.title}</span>
            </button>)}
          </div>
          <div className="sidebar-local-note"><ShieldCheck size={15} /><span>Local workspace · sharing off</span></div>
          <div className="sidebar-bottom">
            <div className="local-agent-mini"><span className={`connection-dot ${agentConnected ? 'connected' : ''}`} /><div><strong>Local agent</strong><small>{agentConnected ? 'Connected through MCP' : 'Waiting for MCP setup'}</small></div></div>
          </div>
        </>}
      </aside>

      <main className="main-column">
        <header className="topbar">
          <div className="breadcrumbs"><span>Personal</span><span className="crumb-separator">/</span><strong>{activeView === 'gaps' ? 'Evidence gaps' : activeView === 'review' ? 'Needs your approval' : activeView === 'activity' ? 'Agent activity' : activeNote?.title ?? 'Notewii Local'}</strong></div>
          <div className="topbar-actions"><span className="saved-state"><Check size={15} /> Saved locally</span><span className="local-pill"><CircleDot size={13} /> Local</span></div>
        </header>

        {error && <div className="error-banner" role="alert"><span>{error}</span><button type="button" onClick={() => void refresh()}>Retry</button></div>}
        {loading && !snapshot ? <div className="loading-state">Opening your local workspace…</div> : activeView === 'review' ? (
          <section className="content-scroll review-page">
            <div className="eyebrow">HUMAN REVIEW</div>
            <h1>Nothing changes until you approve it.</h1>
            <p className="lede">Each proposal is connected to the task, source note, decision and checks that led to it.</p>
            {pending.length === 0 ? <div className="empty-card"><ShieldCheck size={25} /><h2>All caught up</h2><p>Your agent has no pending note changes.</p></div> : pending.map((proposal) => <ProposalCard key={proposal.id} proposal={proposal} note={snapshot.notes.find((note) => note.id === proposal.noteId)} onDecide={decide} version={graphVersion} />)}
          </section>
        ) : activeView === 'gaps' ? (
          <section className="content-scroll review-page">
            <div className="eyebrow">WHAT THE GRAPH IS MISSING</div>
            <h1>Evidence gaps</h1>
            <p className="lede">Relate looks for patterns that are absent: decisions nothing supports, decisions nothing validates, notes with no evidence nearby. Fill a gap yourself from a note, or ask your agent.</p>
            <GapsView gaps={gaps} error={gapsError} pending={gapPending} notes={snapshot?.notes ?? []} onAskAgent={(gap, targetId) => void askAgentForGap(gap, targetId)} onOpenNote={openNote} />
          </section>
        ) : activeView === 'activity' ? (
          <section className="content-scroll review-page">
            <div className="eyebrow">LOCAL RUN HISTORY</div>
            <h1>Agent activity</h1>
            <p className="lede">Runs, context paths and review decisions live in your Relate store.</p>
            <div className="activity-list">
              {snapshot?.tasks.map((task) => <article className="activity-row" key={task.id}><span className="activity-symbol"><Clock3 size={17} /></span><div><strong>{task.title}</strong><p>{task.prompt}</p></div><span className={`status-tag status-${task.status.replaceAll('_', '-')}`}>{task.status.replaceAll('_', ' ')}</span></article>)}
            </div>
            <RecentLinks snapshot={snapshot} />
          </section>
        ) : (
          <section className="content-scroll note-page">
            <div className="note-breadcrumb"><span>Studio</span><span>/</span><span className="note-icon">✳</span><span>{activeNote?.title ?? 'Untitled'}</span></div>
            <div className="note-content">
              <div className="title-row"><span className="note-icon title-icon">✳</span>{isEditing ? <input className="note-title-input" aria-label="Note title" value={editTitle} maxLength={160} onChange={(event) => setEditTitle(event.target.value)} /> : <h1>{activeNote?.title ?? 'Welcome to Notewii'}</h1>}
                {isEditing ? <div className="note-edit-actions"><button className="primary-button" type="button" onClick={(event) => void saveNote(event)} disabled={!editTitle.trim()}><Save size={15} /> Save</button><button className="secondary-button" type="button" onClick={() => { setIsEditing(false); setIsNewNote(false); }}><X size={15} /> Cancel</button></div> : activeNote && <button className="secondary-button edit-note-button" type="button" onClick={beginEditing}><Pencil size={15} /> Edit</button>}
              </div>
              <div className="page-submeta"><span>Updated in your local workspace</span><span className="small-dot">·</span><span>Private by default</span></div>
              {isEditing ? <textarea className="note-editor-body" aria-label="Note body" value={editBody} maxLength={12000} onChange={(event) => setEditBody(event.target.value)} placeholder="Write a thought… Link another note with [[Note title]]." /> : activeNote ? <NoteBody body={activeNote.body} notes={snapshot?.notes ?? []} onOpenNote={openNote} /> : <p className="note-body">Your notes are saved in a local Relate graph.</p>}
              <div className="graph-explainer"><div className="graph-explainer-icon"><Network size={18} /></div><div><strong>Context, connected</strong><p>{contextSummary(noteContext)} An agent working on this note receives only this neighbourhood, never the whole workspace.</p></div></div>
              <NoteGraph context={noteContext?.note.id === activeNote?.id ? noteContext : null} error={noteContextError} onOpenNote={openNote} />
              {noteContext?.note.id === activeNote?.id && <div className="graph-cypher"><CypherBox cypher={noteContext?.cypher} /></div>}
              {activeNote && !isEditing && <div className="insight-grid">
                <ConnectionFinder key={`path-${activeNote.id}`} note={activeNote} notes={snapshot?.notes ?? []} version={graphVersion} />
                <KnowledgeForm key={`knowledge-${activeNote.id}`} note={activeNote} context={noteContext?.note.id === activeNote.id ? noteContext : null} onAdded={() => void refresh()} />
                <NoteHistory note={activeNote} version={graphVersion} />
              </div>}
              <div className="privacy-line"><ShieldCheck size={17} /><span>Notes and graph stay on this device. Your agent provider follows its own local CLI settings.</span></div>
            </div>
          </section>
        )}
      </main>

      <aside className="agent-panel">
        <div className="agent-panel-header"><div className="agent-panel-title"><div className="sparkle-mark"><Sparkles size={17} /></div><div><strong>Local agent</strong><small>{agentConnected ? 'Connected through MCP' : 'Ready for a local handoff'}</small></div></div><span className={`connection-dot ${agentConnected ? 'connected' : ''}`} title={agentConnected ? 'Agent connected' : 'Agent has not called MCP yet'} /></div>
        <div className="agent-panel-scroll">
          <div className="agent-intro"><div className="eyebrow">CONNECTED CONTEXT</div><h2>Bring the right notes together.</h2><p>Relate follows the links between your notes, decisions, evidence and checks.</p></div>
          <label className="search-label" htmlFor="context-search">Search this graph</label>
          <div className="context-search"><Search size={16} /><input id="context-search" value={searchText} onChange={(event) => setSearchText(event.target.value)} placeholder="Search connected notes" /></div>
          <div className="context-list">
            {contextError ? <p className="muted-copy" role="alert">{contextError}</p> : context.length === 0 ? <p className="muted-copy">{searching ? 'Searching the graph…' : searchText.trim() ? 'No note matches this search.' : 'Type a word from a note to see its connected context.'}</p> : context.slice(0, 6).map((item, index) => <div className="context-item" key={`${item.id}-${index}`}><div className="context-path"><strong>{item.sourceTitle}</strong><ArrowRight size={13} /><span>{item.title}</span></div><div className="context-meta"><span className="node-type">{item.type}</span><span>{item.relationPath.length ? item.relationPath.join(' → ') : 'Starting note'}</span></div></div>)}
          </div>

          <div className="agent-divider" />
          <form className="task-form" onSubmit={queueTask}>
            <label htmlFor="task-prompt">Give your agent a task</label>
            <textarea id="task-prompt" value={taskText} maxLength={2400} onChange={(event) => setTaskText(event.target.value)} rows={4} />
            <button className="primary-button" type="submit" disabled={!activeNote || !taskText.trim()}><Plus size={16} /> Add to local queue</button>
          </form>
          {latestTask && <div className="queued-task"><div className="queued-heading"><span className={`connection-dot ${latestTask.status === 'in_progress' ? 'connected' : ''}`} />Latest task <span className={`status-tag status-${latestTask.status.replaceAll('_', '-')}`}>{latestTask.status.replaceAll('_', ' ')}</span></div><p>{latestTask.title}</p><button className="text-button" type="button" onClick={() => copyText(handoffPrompt, 'Agent handoff prompt copied.')}>Copy handoff prompt <Copy size={13} /></button></div>}

          <div className="mcp-card"><div className="mcp-card-title"><Wifi size={15} /><strong>Connect Codex on this device</strong></div><p>Run this once from the project folder. It adds the local MCP bridge to your Codex configuration.</p><code>codex mcp add notewii-local -- node "$PWD/server/mcp-stdio.mjs"</code><button className="text-button" type="button" onClick={() => copyText(setupCommand, 'Codex MCP setup command copied.')}>Copy setup command <Copy size={13} /></button></div>
          <div className="store-card"><div><Network size={15} /><strong>Relate store</strong></div><span>{snapshot?.graph.counts.nodes ?? 0} nodes · {snapshot?.graph.counts.relationships ?? 0} links</span><code>{snapshot?.store.path ?? 'notewii.rl'}</code></div>
          <div className="agent-footnote"><WifiOff size={14} /><span>The app has no cloud services. A coding agent may send prompts to its configured model provider.</span></div>
        </div>
      </aside>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

/** Small stable hash of note titles and bodies (FNV-1a), so edits refresh dependent panels. */
function textHash(notes) {
  let hash = 0x811c9dc5;
  for (const note of notes) {
    const text = `${note.id}\u0000${note.title}\u0000${note.body}\u0001`;
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
  }
  return (hash >>> 0).toString(36);
}

function contextSummary(context) {
  if (!context) return 'Loading the connected context for this note.';
  if (!context.items.length) return 'This note has no connections yet.';
  const counts = new Map();
  for (const item of context.items) counts.set(item.type, (counts.get(item.type) ?? 0) + 1);
  const parts = [...counts].map(([type, count]) => `${count} ${typeName(type)}${count === 1 ? '' : 's'}`);
  return `Relate connects this note to ${parts.join(', ')}.`;
}

function RecentLinks({ snapshot }) {
  if (!snapshot) return null;
  const titles = new Map(snapshot.graph.nodes.map((node) => [node.id, node.title ?? node.id]));
  return <div className="graph-summary"><div className="graph-summary-head"><div><div className="eyebrow">RELATE GRAPH</div><strong>Relationships in this workspace</strong></div><span className="graph-count">{snapshot.graph.counts.nodes} nodes · {snapshot.graph.counts.relationships} links</span></div>
    <div className="graph-links">{snapshot.graph.relationships.filter((link) => link.type !== 'HAS_NOTE').slice(0, 8).map((relationship, index) => <div className="graph-link" key={`${relationship.sourceId}-${relationship.type}-${index}`}><span>{titles.get(relationship.sourceId)}</span><small>{relationship.type.toLowerCase().replaceAll('_', ' ')}</small><span>{titles.get(relationship.targetId)}</span></div>)}</div>
  </div>;
}
