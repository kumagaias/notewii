import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check, ChevronDown, Clock3, FilePlus2, FileText, History, LoaderCircle, Network,
  PanelLeftClose, PanelLeftOpen, Search, Settings2, ShieldCheck, Sparkles, Table2,
} from 'lucide-react';
import { WikiLinks } from './NoteBody.jsx';
import { ProposalCard } from './ProposalCard.jsx';
import { AgentPanel } from './AgentPanel.jsx';
import { RelatePanel } from './RelatePanel.jsx';
import { DatabaseView, RowProperties } from './DatabaseView.jsx';
import { AgentSetupModal, SettingsDialog, agentLabels, useAgentRunner } from './AgentRunner.jsx';
import { LocaleContext, initialLocale, makeT } from './i18n.js';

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

/** Small stable hash of note titles, bodies and values (FNV-1a), so edits refresh dependent views. */
function textHash(notes) {
  let hash = 0x811c9dc5;
  for (const note of notes) {
    const text = `${note.id}\u0000${note.title}\u0000${note.body}\u0000${JSON.stringify(note.values ?? {})}\u0001`;
    for (let index = 0; index < text.length; index += 1) {
      hash ^= text.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
  }
  return (hash >>> 0).toString(36);
}

function readStored(key) {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

function writeStored(key, value) {
  try { window.localStorage.setItem(key, value); } catch { /* Storage can be disabled by the browser. */ }
}

export default function App() {
  const [locale, setLocale] = useState(initialLocale);
  const localeValue = useMemo(() => ({ locale, t: makeT(locale) }), [locale]);
  const { t } = localeValue;
  useEffect(() => { document.documentElement.lang = locale; writeStored('notewii.locale', locale); }, [locale]);

  const [snapshot, setSnapshot] = useState(null);
  // What is open: a note (including a database row) or a database.
  const [selection, setSelection] = useState(() => {
    const saved = readStored('notewii.selection');
    try { return saved ? JSON.parse(saved) : null; } catch { return null; }
  });
  const [view, setView] = useState('page');
  const [collapsed, setCollapsed] = useState(() => window.matchMedia?.('(max-width: 760px)').matches ?? false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [demoMode, setDemoMode] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [relateOpen, setRelateOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [setupDismissed, setSetupDismissed] = useState(false);
  const { runner, runnerError, setRunner } = useAgentRunner(api);
  const dismissSetup = useCallback(() => setSetupDismissed(true), []);
  const showSetup = Boolean(runner && runner.setting === null && !setupDismissed);
  const modalOpen = showSetup || settingsOpen;

  // ⌘K / Ctrl+K opens the graph search from anywhere.
  useEffect(() => {
    const onKey = (event) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setRelateOpen('search'); } };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);
  useEffect(() => { api('/api/health').then((health) => setDemoMode(health.demo === true)).catch(() => {}); }, []);

  const showToast = useCallback((message) => {
    setToast(message);
    window.setTimeout(() => setToast(''), 2400);
  }, []);

  const refresh = useCallback(async () => {
    try {
      setSnapshot(await api('/api/snapshot'));
      setError('');
    } catch {
      setError(t('loadFailed'));
    } finally {
      setLoading(false);
    }
  }, [t]);

  useEffect(() => {
    void refresh();
    const timer = window.setInterval(() => void refresh(), 3000);
    return () => window.clearInterval(timer);
  }, [refresh]);

  const notes = snapshot?.notes ?? [];
  const databases = snapshot?.databases ?? [];
  const pages = notes.filter((note) => !note.databaseId);
  const current = useMemo(() => {
    if (selection?.kind === 'database') {
      const database = databases.find((item) => item.id === selection.id);
      if (database) return { kind: 'database', database };
    }
    const note = notes.find((item) => item.id === selection?.id) ?? pages[0] ?? null;
    return note ? { kind: 'note', note, database: databases.find((item) => item.id === note.databaseId) ?? null } : null;
  }, [selection, notes, pages, databases]);
  const activeNote = current?.kind === 'note' ? current.note : null;
  useEffect(() => { if (selection) writeStored('notewii.selection', JSON.stringify(selection)); }, [selection]);

  const graphVersion = snapshot ? `${snapshot.graph.counts.nodes}:${snapshot.graph.counts.relationships}:${textHash(notes)}` : '';
  const pending = snapshot?.proposals.filter((proposal) => proposal.status === 'pending') ?? [];

  // Connected context and gaps for the Relate panel.
  const [noteContext, setNoteContext] = useState(null);
  const activeNoteKey = activeNote ? `${activeNote.id}\0${activeNote.title}\0${activeNote.body}` : '';
  useEffect(() => {
    if (!activeNote) { setNoteContext(null); return undefined; }
    let cancelled = false;
    api(`/api/notes/${encodeURIComponent(activeNote.id)}/context`).then((result) => { if (!cancelled) setNoteContext(result); }).catch(() => {});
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
      .catch((requestError) => { if (!cancelled) setGapsError(t('gapsUnavailable', { error: requestError.message })); });
    return () => { cancelled = true; };
  }, [graphVersion, t]);

  // The open note is always editable and saves itself, like notewii-cloud.
  const [draft, setDraft] = useState({ id: null, title: '', body: '' });
  const [saveState, setSaveState] = useState('saved');
  const dirty = useRef(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  useEffect(() => {
    if (!activeNote) return;
    if (draft.id !== activeNote.id || !dirty.current) {
      dirty.current = false;
      setDraft({ id: activeNote.id, title: activeNote.title, body: activeNote.body });
    }
    // Only a different note, or a server change while nothing is being typed, replaces the draft.
  }, [activeNote?.id, activeNote?.title, activeNote?.body]);
  useEffect(() => {
    if (!dirty.current || !draft.id || !draft.title.trim()) return undefined;
    setSaveState('saving');
    const timer = window.setTimeout(async () => {
      try {
        await api(`/api/notes/${encodeURIComponent(draft.id)}`, { method: 'PATCH', body: { title: draft.title, body: draft.body } });
        // Keep the draft if more was typed while this save was in flight.
        if (draftRef.current === draft) dirty.current = false;
        setSaveState('saved');
        void refresh();
      } catch (requestError) {
        setSaveState('error');
        showToast(requestError.message);
      }
    }, 600);
    return () => window.clearTimeout(timer);
  }, [draft, refresh, showToast]);
  const editDraft = (patch) => { dirty.current = true; setDraft((previous) => ({ ...previous, ...patch })); };

  // Save the open note's unsaved typing before switching away; the debounce timer would be dropped.
  function flushDraft() {
    const pendingDraft = draftRef.current;
    if (!dirty.current || !pendingDraft.id || !pendingDraft.title.trim()) return;
    dirty.current = false;
    api(`/api/notes/${encodeURIComponent(pendingDraft.id)}`, { method: 'PATCH', body: { title: pendingDraft.title, body: pendingDraft.body } })
      .then(() => { setSaveState('saved'); void refresh(); })
      .catch((requestError) => { setSaveState('error'); showToast(requestError.message); });
  }

  function open(next) {
    flushDraft();
    setSelection(next);
    setView('page');
    setRelateOpen(false);
  }

  async function run(action, success) {
    try {
      const result = await action();
      await refresh();
      if (success) showToast(success);
      return result;
    } catch (requestError) {
      await refresh();
      showToast(requestError.message);
      return null;
    }
  }

  async function createNote() {
    const result = await run(() => api('/api/notes', { method: 'POST', body: { title: t('untitledNote'), body: '' } }));
    if (result) open({ kind: 'note', id: result.note.id });
  }

  async function createDatabase() {
    const result = await run(() => api('/api/databases', { method: 'POST', body: { title: t('untitledDatabase'), locale } }));
    if (result) open({ kind: 'database', id: result.database.id });
  }

  const databaseApi = (database) => ({
    onRename: (title) => run(() => api(`/api/databases/${encodeURIComponent(database.id)}`, { method: 'PATCH', body: { title } })),
    onUpdateProperties: (properties) => run(() => api(`/api/databases/${encodeURIComponent(database.id)}`, { method: 'PATCH', body: { properties } })),
    onAddRow: () => run(() => api(`/api/databases/${encodeURIComponent(database.id)}/rows`, { method: 'POST', body: { title: t('untitled') } })),
    onUpdateRow: (noteId, values) => run(() => api(`/api/databases/${encodeURIComponent(database.id)}/rows/${encodeURIComponent(noteId)}`, { method: 'PATCH', body: { values } })),
    onRenameRow: (noteId, title) => run(() => api(`/api/notes/${encodeURIComponent(noteId)}`, { method: 'PATCH', body: { title, body: notes.find((note) => note.id === noteId)?.body ?? '' } })),
    onOpenRow: (noteId) => open({ kind: 'note', id: noteId }),
  });

  async function chooseAgent(agent) {
    const next = await run(() => api('/api/runner/settings', { method: 'POST', body: { agent } }), agent === 'off' ? t('toastAgentOff') : t('toastAgentOn', { agent: agentLabels[agent] }));
    if (next) { setRunner(next); setSetupDismissed(true); }
  }

  // A chat message becomes a queued task for the open note, then the chosen local agent starts on it.
  async function sendMessage(message) {
    if (!activeNote) return false;
    const started = await run(async () => {
      const { task } = await api('/api/tasks', { method: 'POST', body: { title: message.slice(0, 160), prompt: message, noteId: activeNote.id } });
      // While the agent is busy the message waits in the queue; the next run picks it up.
      if (runner?.run.state === 'running') return runner;
      return api('/api/runner/runs', { method: 'POST', body: { taskId: task.id } });
    });
    if (started) setRunner(started);
    return Boolean(started);
  }

  const [gapPending, setGapPending] = useState(false);
  async function askAgentForGap(gap, targetId) {
    if (gapPending) return;
    setGapPending(true);
    await run(() => api('/api/gaps/tasks', { method: 'POST', body: { gap, targetId } }), t('toastGapQueued'));
    setGapPending(false);
  }

  async function decide(proposal, decision) {
    await run(() => api(`/api/proposals/${encodeURIComponent(proposal.id)}/${decision}`, {
      method: 'POST', body: decision === 'reject' ? { reason: t('rejectedReason') } : {},
    }), decision === 'approve' ? t('toastApproved') : t('toastRejected'));
  }

  async function copyHandoff() {
    try {
      await navigator.clipboard.writeText(HANDOFF_PROMPT);
      showToast(t('toastCopied'));
    } catch {
      showToast(t('toastNoClipboard'));
    }
  }

  const crumb = view === 'review' ? t('approvals') : view === 'activity' ? t('activity')
    : current?.kind === 'database' ? current.database.title : activeNote?.title ?? 'Notewii';

  return <LocaleContext.Provider value={localeValue}>
    <div className="app-shell">
      <aside className={`sidebar ${collapsed ? 'sidebar-collapsed' : ''}`} inert={modalOpen}>
        <div className="sidebar-brand">
          <img className="sidebar-logo" src="/favicon.svg" alt="Notewii" />
          {!collapsed && <span className="workspace-name">{t('personal')}</span>}
          <button className="icon-button sidebar-collapse" type="button" aria-label={collapsed ? t('expandSidebar') : t('collapseSidebar')} onClick={() => setCollapsed(!collapsed)}>
            {collapsed ? <PanelLeftOpen size={17} /> : <PanelLeftClose size={17} />}
          </button>
        </div>
        {!collapsed && <>
          <nav className="sidebar-nav" aria-label={t('personal')}>
            <button className="nav-item" type="button" aria-haspopup="dialog" onClick={() => setRelateOpen('search')}><Search size={16} /><span>{t('search')}</span><kbd className="nav-kbd">⌘K</kbd></button>
            <button className={view === 'review' ? 'nav-item nav-item-active' : 'nav-item'} type="button" onClick={() => { flushDraft(); setView('review'); }}><ShieldCheck size={16} /><span>{t('approvals')}</span>{pending.length > 0 && <span className="count-pill">{pending.length}</span>}</button>
            <button className={view === 'activity' ? 'nav-item nav-item-active' : 'nav-item'} type="button" onClick={() => { flushDraft(); setView('activity'); }}><History size={16} /><span>{t('activity')}</span></button>
          </nav>
          <div className="sidebar-section-head"><span>{t('pages')}</span><div>
            <button className="icon-button" type="button" aria-label={t('newDatabase')} title={t('newDatabase')} onClick={() => void createDatabase()}><Table2 size={15} /></button>
            <button className="icon-button" type="button" aria-label={t('newNote')} title={t('newNote')} onClick={() => void createNote()}><FilePlus2 size={15} /></button>
          </div></div>
          <div className="page-tree">
            {pages.map((note) => <button key={note.id} type="button" className={`page-row ${view === 'page' && activeNote?.id === note.id ? 'page-row-active' : ''}`} onClick={() => open({ kind: 'note', id: note.id })}>
              <FileText size={15} /><span className="page-name">{note.title || t('untitled')}</span>
            </button>)}
            {databases.map((database) => <DatabaseTree key={database.id} database={database} notes={notes} view={view} current={current} onOpen={open} t={t} />)}
            {snapshot && pages.length === 0 && databases.length === 0 && <p className="muted-empty">{t('emptyWorkspace')}</p>}
          </div>
          <div className="sidebar-bottom">
            <button className="nav-item" type="button" onClick={() => setSettingsOpen(true)}><Settings2 size={16} /><span>{t('settings')}</span></button>
            <p className="sidebar-footnote">{demoMode ? t('demoFootnote') : t('footnote')}</p>
          </div>
        </>}
        {collapsed && <button className="icon-button collapsed-settings" type="button" aria-label={t('settings')} onClick={() => setSettingsOpen(true)}><Settings2 size={16} /></button>}
      </aside>

      <main className="main-column" inert={modalOpen}>
        <header className="app-topbar">
          <div className="topbar-breadcrumb"><span>{t('personal')}</span><span>/</span>{current?.kind === 'note' && current.database && view === 'page' && <><span>{current.database.title}</span><span>/</span></>}<span>{crumb}</span></div>
          <div className="topbar-actions">
            <span className="save-indicator">{saveState === 'saving' ? <><LoaderCircle className="spin" size={14} /> {t('saving')}</> : <><Check size={14} /> {demoMode ? t('demo') : t('saved')}</>}</span>
            {view === 'page' && activeNote && <button className="button button-relate" type="button" aria-haspopup="dialog" aria-expanded={Boolean(relateOpen)} onClick={() => setRelateOpen('related')}><Network size={16} /><span>{t('findRelated')}</span></button>}
            <button className={`button button-ai ${panelOpen ? 'button-ai-active' : ''}`} type="button" aria-pressed={panelOpen} onClick={() => setPanelOpen(!panelOpen)}><Sparkles size={15} />{panelOpen ? t('closeAgent') : t('openAgent')}</button>
          </div>
        </header>
        {error && <div className="error-banner" role="alert"><span>{error}</span><button className="text-button" type="button" onClick={() => void refresh()}>{t('retry')}</button></div>}
        <div className="workspace-scroll">
          {loading && !snapshot ? <p className="loading-state">{t('opening')}</p>
            : view === 'review' ? <section className="list-page">
              <h1>{t('approvals')}</h1>
              {pending.length === 0 ? <p className="muted-copy">{t('allCaughtUp')}</p> : pending.map((proposal) => <ProposalCard key={proposal.id} proposal={proposal} note={notes.find((note) => note.id === proposal.noteId)} onDecide={decide} version={graphVersion} />)}
            </section>
              : view === 'activity' ? <section className="list-page">
                <h1>{t('activity')}</h1>
                {snapshot?.tasks.length ? <ul className="activity-list">{snapshot.tasks.map((task) => <li className="activity-row" key={task.id}><Clock3 size={16} /><div><strong>{task.title}</strong><p>{task.prompt}</p></div><span className={`status-tag status-${task.status.replaceAll('_', '-')}`}>{t(`status_${task.status}`)}</span></li>)}</ul>
                  : <p className="muted-copy">{t('noActivity')}</p>}
              </section>
                : current?.kind === 'database' ? <DatabaseView key={current.database.id} database={current.database} notes={notes} {...databaseApi(current.database)} />
                  : activeNote && draft.id === activeNote.id ? <section className="note-editor">
                    <input className="page-title-input" aria-label={t('noteTitle')} value={draft.title} maxLength={160} placeholder={t('untitled')} onChange={(event) => editDraft({ title: event.target.value })} />
                    {current.database && <RowProperties database={current.database} note={activeNote} notes={notes} onUpdateRow={databaseApi(current.database).onUpdateRow} />}
                    <textarea className="page-body-input" aria-label={t('noteBody')} value={draft.body} maxLength={12000} placeholder={t('bodyPlaceholder')} onChange={(event) => editDraft({ body: event.target.value })} />
                    <WikiLinks body={draft.body} notes={notes} onOpenNote={(id) => open({ kind: 'note', id })} label={t('linkedNotes')} />
                  </section>
                    : <section className="note-editor empty-page"><h1>{t('welcome')}</h1><p className="muted-copy">{t('emptyWorkspace')}</p>
                      <div className="empty-actions"><button className="primary-button" type="button" onClick={() => void createNote()}><FilePlus2 size={15} /> {t('newNote')}</button><button className="secondary-button" type="button" onClick={() => void createDatabase()}><Table2 size={15} /> {t('newDatabase')}</button></div></section>}
        </div>
      </main>

      {panelOpen && <div className="panel-slot" inert={modalOpen}><AgentPanel runner={runner} tasks={snapshot?.tasks} note={activeNote} onSend={sendMessage} onStop={() => void run(() => api('/api/runner/stop', { method: 'POST', body: {} }).then(setRunner))} onChooseAgent={(agent) => void chooseAgent(agent)} onOpenSettings={() => setSettingsOpen(true)} onClose={() => setPanelOpen(false)} /></div>}
      {relateOpen && <RelatePanel key={relateOpen} initialView={activeNote ? relateOpen : 'search'} api={api} note={activeNote} notes={notes} noteContext={noteContext} gaps={gaps} gapsError={gapsError} gapPending={gapPending} version={graphVersion}
        onAskAgent={(gap, targetId) => void askAgentForGap(gap, targetId)} onOpenNote={(id) => open({ kind: 'note', id })} onAdded={() => void refresh()} onClose={() => setRelateOpen(false)} />}
      {settingsOpen && <SettingsDialog runner={runner} runnerError={runnerError} onChoose={(agent) => void chooseAgent(agent)} onAutoApply={(autoApply) => void run(() => api('/api/runner/settings', { method: 'POST', body: { autoApply } }).then(setRunner))} onLocale={setLocale} onCopyHandoff={() => void copyHandoff()} onClose={() => setSettingsOpen(false)} />}
      {showSetup && !settingsOpen && <AgentSetupModal runner={runner} onChoose={(agent) => void chooseAgent(agent)} onDismiss={dismissSetup} />}
      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  </LocaleContext.Provider>;
}

function DatabaseTree({ database, notes, view, current, onOpen, t }) {
  const [expanded, setExpanded] = useState(false);
  const rows = database.rowIds.map((id) => notes.find((note) => note.id === id)).filter(Boolean);
  const active = view === 'page' && current?.kind === 'database' && current.database.id === database.id;
  return <div className="tree-branch">
    <div className={`page-row ${active ? 'page-row-active' : ''}`}>
      <button className="tree-toggle icon-button" type="button" aria-label={expanded ? t('collapse') : t('expand')} aria-expanded={expanded} onClick={() => setExpanded(!expanded)}><ChevronDown size={13} className={expanded ? '' : 'rotated'} /></button>
      <button className="page-select" type="button" onClick={() => onOpen({ kind: 'database', id: database.id })}><Table2 size={15} /><span className="page-name">{database.title || t('untitled')}</span></button>
    </div>
    {expanded && rows.map((row) => <button key={row.id} type="button" className={`page-row page-row-child ${view === 'page' && current?.kind === 'note' && current.note.id === row.id ? 'page-row-active' : ''}`} onClick={() => onOpen({ kind: 'note', id: row.id })}>
      <FileText size={14} /><span className="page-name">{row.title || t('untitled')}</span>
    </button>)}
  </div>;
}

const HANDOFF_PROMPT = 'Use the Notewii Local MCP tools. Get the next queued task; it includes the note\'s connected Relate context. Use get_note_context if you need more. Propose a note update that cites the ids of the decisions, evidence or checks that support it (citedNodeIds), explain the rationale, and record the outcome. Do not edit the note directly; leave the final change pending for human approval in Notewii.';
