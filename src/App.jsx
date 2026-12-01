import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ArrowRight, Check, ChevronDown, CircleDot, Clock3, Copy, FileText,
  History, Network, PanelLeftClose, PanelLeftOpen, Pencil, Plus, Save,
  Search, ShieldCheck, Sparkles, ThumbsDown, ThumbsUp, Wifi, WifiOff, X,
} from 'lucide-react';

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
  const pending = snapshot?.proposals.filter((proposal) => proposal.status === 'pending') ?? [];
  const latestTask = snapshot?.tasks[0];
  const agentConnected = snapshot?.agent.lastSeenAt && Date.now() - new Date(snapshot.agent.lastSeenAt).getTime() < 60_000;

  useEffect(() => {
    if (!searchText.trim()) {
      setContext([]);
      return undefined;
    }
    let cancelled = false;
    const timer = window.setTimeout(async () => {
      try {
        const result = await api(`/api/context?query=${encodeURIComponent(searchText)}`);
        if (!cancelled) setContext(result.items);
      } catch {
        if (!cancelled) setContext([]);
      }
    }, 160);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [searchText, snapshot]);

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
  const handoffPrompt = 'Use the Notewii Local MCP tools. Get the next queued task, search connected context for the note, propose a note update with its evidence and rationale, and record the outcome. Do not edit the note directly; leave the final change pending for human approval in the Notewii sidebar.';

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
          </nav>
          <div className="sidebar-section-head"><span>PAGES</span><button className="icon-button small-icon" type="button" aria-label="Create a local note" onClick={() => void addNote()}><Plus size={15} /></button></div>
          <div className="page-tree">
            {snapshot?.notes.map((note) => <button key={note.id} type="button" className={`page-row ${activeNote?.id === note.id && activeView === 'notes' ? 'page-row-active' : ''}`} onClick={() => { setActiveNoteId(note.id); setActiveView('notes'); setIsEditing(false); }}>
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
          <div className="breadcrumbs"><span>Personal</span><span className="crumb-separator">/</span><strong>{activeView === 'review' ? 'Needs your approval' : activeView === 'activity' ? 'Agent activity' : activeNote?.title ?? 'Notewii Local'}</strong></div>
          <div className="topbar-actions"><span className="saved-state"><Check size={15} /> Saved locally</span><span className="local-pill"><CircleDot size={13} /> Local</span></div>
        </header>

        {error && <div className="error-banner" role="alert"><span>{error}</span><button type="button" onClick={() => void refresh()}>Retry</button></div>}
        {loading && !snapshot ? <div className="loading-state">Opening your local workspace…</div> : activeView === 'review' ? (
          <section className="content-scroll review-page">
            <div className="eyebrow">HUMAN REVIEW</div>
            <h1>Nothing changes until you approve it.</h1>
            <p className="lede">Each proposal is connected to the task, source note, decision and checks that led to it.</p>
            {pending.length === 0 ? <div className="empty-card"><ShieldCheck size={25} /><h2>All caught up</h2><p>Your agent has no pending note changes.</p></div> : pending.map((proposal) => <ProposalCard key={proposal.id} proposal={proposal} note={snapshot.notes.find((note) => note.id === proposal.noteId)} onDecide={decide} />)}
          </section>
        ) : activeView === 'activity' ? (
          <section className="content-scroll review-page">
            <div className="eyebrow">LOCAL RUN HISTORY</div>
            <h1>Agent activity</h1>
            <p className="lede">Runs, context paths and review decisions live in your Relate store.</p>
            <div className="activity-list">
              {snapshot?.tasks.map((task) => <article className="activity-row" key={task.id}><span className="activity-symbol"><Clock3 size={17} /></span><div><strong>{task.title}</strong><p>{task.prompt}</p></div><span className={`status-tag status-${task.status.replaceAll('_', '-')}`}>{task.status.replaceAll('_', ' ')}</span></article>)}
            </div>
            <GraphSummary snapshot={snapshot} />
          </section>
        ) : (
          <section className="content-scroll note-page">
            <div className="note-breadcrumb"><span>Studio</span><span>/</span><span className="note-icon">✳</span><span>{activeNote?.title ?? 'Untitled'}</span></div>
            <div className="note-content">
              <div className="title-row"><span className="note-icon title-icon">✳</span>{isEditing ? <input className="note-title-input" aria-label="Note title" value={editTitle} maxLength={160} onChange={(event) => setEditTitle(event.target.value)} /> : <h1>{activeNote?.title ?? 'Welcome to Notewii'}</h1>}
                {isEditing ? <div className="note-edit-actions"><button className="primary-button" type="button" onClick={(event) => void saveNote(event)} disabled={!editTitle.trim()}><Save size={15} /> Save</button><button className="secondary-button" type="button" onClick={() => { setIsEditing(false); setIsNewNote(false); }}><X size={15} /> Cancel</button></div> : activeNote && <button className="secondary-button edit-note-button" type="button" onClick={beginEditing}><Pencil size={15} /> Edit</button>}
              </div>
              <div className="page-submeta"><span>Updated in your local workspace</span><span className="small-dot">·</span><span>Private by default</span></div>
              {isEditing ? <textarea className="note-editor-body" aria-label="Note body" value={editBody} maxLength={12000} onChange={(event) => setEditBody(event.target.value)} placeholder="Write a thought…" /> : <p className="note-body">{activeNote?.body ?? 'Your notes are saved in a local Relate graph.'}</p>}
              <div className="graph-explainer"><div className="graph-explainer-icon"><Network size={18} /></div><div><strong>Context, connected</strong><p>This note links to evidence, a decision, a task and a persistence check. The agent receives only the connected context needed for its task.</p></div></div>
              <GraphSummary snapshot={snapshot} />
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
            {context.length === 0 ? <p className="muted-copy">Type a word from a note to see its connected context.</p> : context.slice(0, 6).map((item, index) => <div className="context-item" key={`${item.id}-${index}`}><div className="context-path"><strong>{item.sourceTitle}</strong><ArrowRight size={13} /><span>{item.title}</span></div><div className="context-meta"><span className="node-type">{item.type}</span><span>{item.relationPath.length ? item.relationPath.join(' → ') : 'Starting note'}</span></div></div>)}
          </div>

          <div className="agent-divider" />
          <form className="task-form" onSubmit={queueTask}>
            <label htmlFor="task-prompt">Give your agent a task</label>
            <textarea id="task-prompt" value={taskText} maxLength={2400} onChange={(event) => setTaskText(event.target.value)} rows={4} />
            <button className="primary-button" type="submit" disabled={!activeNote || !taskText.trim()}><Plus size={16} /> Add to local queue</button>
          </form>
          {latestTask && <div className="queued-task"><div className="queued-heading"><span className={`connection-dot ${latestTask.status === 'in_progress' ? 'connected' : ''}`} />Latest task <span className={`status-tag status-${latestTask.status.replaceAll('_', '-')}`}>{latestTask.status.replaceAll('_', ' ')}</span></div><p>{latestTask.title}</p><button className="text-button" type="button" onClick={() => copyText(handoffPrompt, 'Agent handoff prompt copied.')}>Copy handoff prompt <Copy size={13} /></button></div>}

          <div className="mcp-card"><div className="mcp-card-title"><Wifi size={15} /><strong>Connect Codex on this device</strong></div><p>Run this once from the project folder. It adds the local MCP bridge to your Codex configuration.</p><code>codex mcp add notewii-local -- node "$PWD/server/mcp-stdio.mjs"</code><button className="text-button" type="button" onClick={() => copyText(setupCommand, 'Codex MCP setup command copied.')}>Copy setup command <Copy size={13} /></button></div>
          <div className="store-card"><div><Network size={15} /><strong>Relate store</strong></div><span>{snapshot?.graph.counts.nodes ?? 0} nodes · {snapshot?.graph.counts.relationships ?? 0} links</span><code>{snapshot?.store.path ?? 'data/notewii.rl'}</code></div>
          <div className="agent-footnote"><WifiOff size={14} /><span>The app has no cloud services. A coding agent may send prompts to its configured model provider.</span></div>
        </div>
      </aside>
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}

function ProposalCard({ proposal, note, onDecide }) {
  return <article className="proposal-card">
    <div className="proposal-head"><div><div className="eyebrow">PROPOSED NOTE UPDATE</div><h2>{proposal.title}</h2></div><span className="status-tag status-waiting-approval">Pending</span></div>
    <div className="proposal-context"><span>Task</span><ArrowRight size={13} /><span>{proposal.noteTitle}</span><ArrowRight size={13} /><span>Relate context</span></div>
    <div className="proposal-grid"><div><span className="field-label">CURRENT NOTE</span><p>{note?.body}</p></div><div><span className="field-label">PROPOSED</span><p>{proposal.proposedBody}</p></div></div>
    <div className="rationale"><strong>Why this change</strong><p>{proposal.rationale}</p></div>
    <div className="proposal-actions"><button className="secondary-button" type="button" onClick={() => onDecide(proposal, 'reject')}><ThumbsDown size={15} /> Reject</button><button className="primary-button" type="button" onClick={() => onDecide(proposal, 'approve')}><ThumbsUp size={15} /> Approve update</button></div>
  </article>;
}

function GraphSummary({ snapshot }) {
  if (!snapshot) return null;
  return <div className="graph-summary"><div className="graph-summary-head"><div><div className="eyebrow">RELATE GRAPH</div><strong>Why this context?</strong></div><span className="graph-count">{snapshot.graph.counts.nodes} nodes</span></div>
    <div className="graph-links">{snapshot.graph.relationships.slice(0, 5).map((relationship, index) => {
      const source = snapshot.graph.nodes.find((node) => node.id === relationship.sourceId);
      const target = snapshot.graph.nodes.find((node) => node.id === relationship.targetId);
      return <div className="graph-link" key={`${relationship.sourceId}-${relationship.type}-${index}`}><span>{source?.title ?? source?.id}</span><small>{relationship.type.toLowerCase().replaceAll('_', ' ')}</small><span>{target?.title ?? target?.id}</span></div>;
    })}</div>
  </div>;
}
