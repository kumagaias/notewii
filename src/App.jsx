import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Check, ChevronDown, Clock3, FilePlus2, FolderCode, FolderPlus, History, House, LoaderCircle,
  PanelLeftClose, PanelLeftOpen, Search, Settings2, ShieldCheck, Sparkles, Database,
} from 'lucide-react';
import { BodyEditor, RelatedPages } from './NoteBody.jsx';
import { ProposalCard } from './ProposalCard.jsx';
import { AgentPanel } from './AgentPanel.jsx';
import { SearchDialog } from './SearchDialog.jsx';
import { PageTree, buildTree } from './PageTree.jsx';
import { WorkspaceDialog, WorkspaceToggle, boardOf, folderName, workspaceOf } from './Workspace.jsx';
import { FavoriteToggle, Home, HomeList, SidebarFavorites, favoriteItems, openableItems } from './Home.jsx';
import { ConfidentialNotice, ConfidentialToggle, PrivacySettings } from './Privacy.jsx';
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
  // What is open: home, a note (including a database row) or a database.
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
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // The workspace folder dialog: null is closed, 'new' creates a workspace page, 'page' is the open page.
  const [workspaceDialog, setWorkspaceDialog] = useState(null);
  const [setupDismissed, setSetupDismissed] = useState(false);
  const { runner, runnerError, setRunner } = useAgentRunner(api);
  const dismissSetup = useCallback(() => setSetupDismissed(true), []);
  const showSetup = Boolean(runner && runner.setting === null && !setupDismissed);
  const modalOpen = showSetup || settingsOpen || searchOpen;

  // ⌘K / Ctrl+K opens the graph search from anywhere.
  useEffect(() => {
    const onKey = (event) => { if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') { event.preventDefault(); setSearchOpen(true); } };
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
    if (!snapshot) return null;
    if (selection?.kind === 'database') {
      const database = databases.find((item) => item.id === selection.id);
      if (database) return { kind: 'database', database };
    }
    const note = notes.find((item) => item.id === selection?.id);
    return note ? { kind: 'note', note, database: databases.find((item) => item.id === note.databaseId) ?? null } : { kind: 'home' };
  }, [selection, snapshot]);
  const activeNote = current?.kind === 'note' ? current.note : null;
  const pageItem = current?.kind === 'database' ? current.database : activeNote;
  const setConfidential = (confidential) => run(() => api('/api/privacy/confidential', { method: 'POST', body: { id: pageItem.id, confidential } }));
  const setFavorite = (favorite) => run(() => api('/api/pages/favorite', { method: 'POST', body: { id: pageItem.id, favorite } }));
  const isHome = view === 'page' && current?.kind === 'home';
  const isOpen = (item) => view === 'page' && pageItem?.id === item.id;
  useEffect(() => { if (selection) writeStored('notewii.selection', JSON.stringify(selection)); }, [selection]);

  const graphVersion = snapshot ? `${snapshot.graph.counts.nodes}:${snapshot.graph.counts.relationships}:${textHash(notes)}` : '';
  const pending = snapshot?.proposals.filter((proposal) => proposal.status === 'pending') ?? [];

  // Pages Relate finds connected to the open page, shown under it.
  const [noteContext, setNoteContext] = useState(null);
  const activeNoteKey = activeNote ? `${activeNote.id}\0${activeNote.title}\0${activeNote.body}` : '';
  useEffect(() => {
    if (!activeNote) { setNoteContext(null); return undefined; }
    let cancelled = false;
    api(`/api/notes/${encodeURIComponent(activeNote.id)}/context`).then((result) => { if (!cancelled) setNoteContext(result); }).catch(() => {});
    return () => { cancelled = true; };
    // activeNoteKey and graphVersion capture every input that changes the neighbourhood.
  }, [activeNoteKey, graphVersion]);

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
    setSearchOpen(false);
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

  async function createNote(parentId = null) {
    const result = await run(async () => {
      const created = await api('/api/notes', { method: 'POST', body: { title: t('untitledNote'), body: '' } });
      if (parentId) await api('/api/pages/move', { method: 'POST', body: { id: created.note.id, parentId, index: 10000 } });
      return created;
    });
    if (result) open({ kind: 'note', id: result.note.id });
  }

  // Drag and drop in the sidebar: place a page or database at `index` under `parentId` (null is the top level).
  const movePage = (id, parentId, index) => run(() => api('/api/pages/move', { method: 'POST', body: { id, parentId, index } }));

  async function createDatabase() {
    const result = await run(() => api('/api/databases', { method: 'POST', body: { title: t('untitledDatabase'), locale } }));
    if (result) open({ kind: 'database', id: result.database.id });
  }

  const databaseApi = (database) => ({
    onRename: (title) => run(() => api(`/api/databases/${encodeURIComponent(database.id)}`, { method: 'PATCH', body: { title } })),
    onUpdateProperty: (change) => run(() => api(`/api/databases/${encodeURIComponent(database.id)}`, { method: 'PATCH', body: change })),
    onAddRow: (row = { title: t('untitled') }) => run(() => api(`/api/databases/${encodeURIComponent(database.id)}/rows`, { method: 'POST', body: row })),
    onSaveText: (noteId, text) => run(() => api(`/api/notes/${encodeURIComponent(noteId)}`, { method: 'PATCH', body: text })),
    onUpdateRow: (noteId, values) => run(() => api(`/api/databases/${encodeURIComponent(database.id)}/rows/${encodeURIComponent(noteId)}`, { method: 'PATCH', body: { values } })),
    onRenameRow: (noteId, title) => run(() => api(`/api/notes/${encodeURIComponent(noteId)}`, { method: 'PATCH', body: { title, body: notes.find((note) => note.id === noteId)?.body ?? '' } })),
    onOpenRow: (noteId) => open({ kind: 'note', id: noteId }),
  });

  // Errors reach the dialog, which shows them next to the path.
  async function saveWorkspace(path) {
    const body = { path, locale, ...(workspaceDialog === 'page' ? { id: activeNote.id } : {}) };
    const { workspace } = await api('/api/workspaces', { method: 'POST', body });
    await refresh();
    setWorkspaceDialog(null);
    if (path !== null) open({ kind: 'note', id: workspace.id });
  }

  async function chooseAgent(agent) {
    const next = await run(() => api('/api/runner/settings', { method: 'POST', body: { agent } }), agent === 'off' ? t('toastAgentOff') : t('toastAgentOn', { agent: agentLabels[agent] }));
    if (next) { setRunner(next); setSetupDismissed(true); }
  }

  async function chooseModel(agent, model) {
    const next = await run(() => api('/api/runner/settings', { method: 'POST', body: { agent, model } }));
    if (next) setRunner(next);
  }

  // The page the chat is about: the open note, or the open database page.
  const chatPage = current?.kind === 'database' ? { databaseId: current.database.id, title: current.database.title, confidential: current.database.confidential }
      : activeNote ? { noteId: activeNote.id, title: activeNote.title, confidential: activeNote.confidential } : null;

  // When a message sent from the open page led to a new page or database, show it. Someone who has
  // moved on or is typing is not interrupted; the chat keeps a button that opens it.
  const sentFrom = useRef(new Map());
  useEffect(() => {
    for (const task of snapshot?.tasks ?? []) {
      if (!sentFrom.current.has(task.id) || ['queued', 'in_progress', 'waiting_approval'].includes(task.status)) continue;
      const pageId = sentFrom.current.get(task.id);
      sentFrom.current.delete(task.id);
      if (task.created.length && view === 'page' && pageItem?.id === pageId && !dirty.current && !modalOpen) open(task.created[0]);
    }
  }, [snapshot]);

  // A chat message becomes a queued task for the open page, then the chosen local agent starts on it.
  async function sendMessage(message) {
    if (!chatPage) return false;
    if (chatPage.confidential) return false;
    const { title, confidential, ...target } = chatPage;
    const started = await run(async () => {
      const { task } = await api('/api/tasks', { method: 'POST', body: { title: message.slice(0, 160), prompt: message, ...target } });
      sentFrom.current.set(task.id, pageItem.id);
      // While the agent is busy the message waits in the queue; the next run picks it up.
      if (runner?.run.state === 'running') return runner;
      return api('/api/runner/runs', { method: 'POST', body: { taskId: task.id } });
    });
    if (started) setRunner(started);
    return Boolean(started);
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

  const tree = { pages, databases, notes, isActive: isOpen, onOpen: open, onMove: (id, parentId, index) => void movePage(id, parentId, index), onAddChild: (id) => void createNote(id) };
  const board = boardOf(activeNote, databases);
  const folder = folderName(workspaceOf(pageItem, notes, databases)?.workspacePath);
  const crumb = view === 'review' ? t('approvals') : view === 'activity' ? t('activity')
    : current?.kind === 'database' ? current.database.title : isHome ? t('home') : activeNote?.title ?? 'Notewii';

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
            <button className={isHome ? 'nav-item nav-item-active' : 'nav-item'} type="button" onClick={() => open({ kind: 'home' })}><House size={16} /><span>{t('home')}</span></button>
            <button className="nav-item" type="button" aria-haspopup="dialog" onClick={() => setSearchOpen(true)}><Search size={16} /><span>{t('search')}</span><kbd className="nav-kbd">⌘K</kbd></button>
            <button className={view === 'review' ? 'nav-item nav-item-active' : 'nav-item'} type="button" onClick={() => { flushDraft(); setView('review'); }}><ShieldCheck size={16} /><span>{t('approvals')}</span>{pending.length > 0 && <span className="count-pill">{pending.length}</span>}</button>
            <button className={view === 'activity' ? 'nav-item nav-item-active' : 'nav-item'} type="button" onClick={() => { flushDraft(); setView('activity'); }}><History size={16} /><span>{t('activity')}</span></button>
          </nav>
          <SidebarFavorites items={favoriteItems(openableItems(notes, databases))} isActive={isOpen} onOpen={open} />
          <div className="page-tree">
            <div className="sidebar-section-head"><span>{t('workspaces')}</span><div>
              <button className="icon-button has-tip" type="button" aria-label={t('newWorkspace')} data-tip={t('newWorkspace')} aria-haspopup="dialog" onClick={() => setWorkspaceDialog('new')}><FolderPlus size={15} /></button>
            </div></div>
            <PageTree label={t('workspaces')} show={(item) => Boolean(item.workspacePath)} {...tree} />
            <div className="sidebar-section-head"><span>{t('pages')}</span><div>
              <button className="icon-button has-tip" type="button" aria-label={t('newDatabase')} data-tip={t('newDatabase')} onClick={() => void createDatabase()}><Database size={15} /></button>
              <button className="icon-button has-tip" type="button" aria-label={t('newNote')} data-tip={t('newNote')} onClick={() => void createNote(null)}><FilePlus2 size={15} /></button>
            </div></div>
            <PageTree label={t('pages')} show={(item) => !item.workspacePath} {...tree} />
            {snapshot && pages.length === 0 && databases.length === 0 && <p className="muted-empty">{t('emptyWorkspace')}</p>}
          </div>
          <div className="sidebar-bottom">
            <button className="nav-item" type="button" onClick={() => setSettingsOpen(true)}><Settings2 size={16} /><span>{t('settings')}</span></button>
            {demoMode && <p className="sidebar-footnote">{t('demoFootnote')}</p>}
          </div>
        </>}
        {collapsed && <button className="icon-button collapsed-settings" type="button" aria-label={t('settings')} onClick={() => setSettingsOpen(true)}><Settings2 size={16} /></button>}
      </aside>

      <main className="main-column" inert={modalOpen}>
        <header className="app-topbar">
          <div className="topbar-breadcrumb"><span>{t('personal')}</span><span>/</span>{current?.kind === 'note' && current.database && view === 'page' && <><span>{current.database.title}</span><span>/</span></>}<span>{crumb}</span></div>
          <div className="topbar-actions">
            {!isHome && <><span className="save-indicator">{saveState === 'saving' ? <><LoaderCircle className="spin" size={14} /> {t('saving')}</> : <><Check size={14} /> {demoMode ? t('demo') : t('saved')}</>}</span>
            {view === 'page' && <WorkspaceToggle page={activeNote} onOpen={() => setWorkspaceDialog('page')} />}
            {view === 'page' && <FavoriteToggle item={pageItem} onChange={(favorite) => void setFavorite(favorite)} />}
            {view === 'page' && <ConfidentialToggle item={pageItem} onChange={(confidential) => void setConfidential(confidential)} />}
            <button className={`button button-ai ${panelOpen ? 'button-ai-active' : ''}`} type="button" aria-pressed={panelOpen} onClick={() => setPanelOpen(!panelOpen)}><Sparkles size={15} />{panelOpen ? t('closeAgent') : t('openAgent')}</button></>}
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
                : current?.kind === 'database' ? <><ConfidentialNotice item={current.database} /><DatabaseView key={current.database.id} database={current.database} notes={notes} tasks={snapshot.tasks} {...databaseApi(current.database)} /></>
                  : activeNote && draft.id === activeNote.id ? <section className={board ? 'note-editor workspace-page' : 'note-editor'}>
                    <input className="page-title-input" aria-label={t('noteTitle')} value={draft.title} maxLength={160} placeholder={t('untitled')} onChange={(event) => editDraft({ title: event.target.value })} />
                    <ConfidentialNotice item={activeNote} />
                    {activeNote.workspacePath && <p className="workspace-path"><FolderCode size={15} /> {activeNote.workspacePath}</p>}
                    {board && <DatabaseView key={board.id} embedded database={board} notes={notes} tasks={snapshot.tasks} {...databaseApi(board)} />}
                    {activeNote.workspacePath && <section className="workspace-section"><div className="workspace-section-head"><h2>{t('pages')}</h2>
                      <button className="text-button" type="button" onClick={() => void createNote(activeNote.id)}><FilePlus2 size={15} /> {t('newPageButton')}</button></div>
                      <HomeList items={(buildTree(pages, databases).get(activeNote.id) ?? []).filter((item) => !item.board)} empty={t('noSubpages')} onOpen={open} /></section>}
                    {current.database && <RowProperties database={current.database} note={activeNote} notes={notes} onUpdateRow={databaseApi(current.database).onUpdateRow} />}
                    <BodyEditor key={activeNote.id} body={draft.body} notes={notes} label={t('noteBody')} placeholder={t('bodyPlaceholder')} editHint={t('clickToEdit')}
                      onChange={(body) => editDraft({ body })} onOpenNote={(id) => open({ kind: 'note', id })} />
                    <RelatedPages context={noteContext?.note.id === activeNote.id ? noteContext : null} notes={notes} onOpenNote={(id) => open({ kind: 'note', id })} />
                  </section>
                    : isHome && <Home pages={pages} notes={notes} databases={databases} onOpen={open} onSearch={() => setSearchOpen(true)} onNewPage={() => void createNote()} onNewDatabase={() => void createDatabase()} onNewWorkspace={() => setWorkspaceDialog('new')} />}
        </div>
      </main>

      {panelOpen && !isHome && <div className="panel-slot" inert={modalOpen}><AgentPanel runner={runner} tasks={snapshot?.tasks} pages={openableItems(notes, databases)} onOpen={open} note={chatPage} folder={folder} onSend={sendMessage} onStop={() => void run(() => api('/api/runner/stop', { method: 'POST', body: {} }).then(setRunner))} onChooseAgent={(agent) => void chooseAgent(agent)} onChooseModel={(agent, model) => void chooseModel(agent, model)} onOpenSettings={() => setSettingsOpen(true)} onClose={() => setPanelOpen(false)} /></div>}
      {searchOpen && <SearchDialog api={api} notes={notes} version={graphVersion} onOpenNote={(id) => open({ kind: 'note', id })} onClose={() => setSearchOpen(false)} />}
      {settingsOpen && <SettingsDialog runner={runner} runnerError={runnerError} onChoose={(agent) => void chooseAgent(agent)} onChooseModel={(agent, model) => void chooseModel(agent, model)} onAutoApply={(autoApply) => void run(() => api('/api/runner/settings', { method: 'POST', body: { autoApply } }).then(setRunner))} onLocale={setLocale} onCopyHandoff={() => void copyHandoff()} onClose={() => setSettingsOpen(false)}>
        <PrivacySettings terms={snapshot?.sensitiveTerms ?? []} onAdd={(value) => run(() => api('/api/privacy/terms', { method: 'POST', body: { value } }))}
          onRemove={(id) => void run(() => api('/api/privacy/terms/remove', { method: 'POST', body: { id } }))} />
      </SettingsDialog>}
      {workspaceDialog && (workspaceDialog === 'new' || activeNote) && <WorkspaceDialog key={workspaceDialog} page={workspaceDialog === 'page' ? activeNote : null} onClose={() => setWorkspaceDialog(null)}
        onChoose={() => api('/api/workspaces/choose', { method: 'POST', body: {} }).then((result) => result.path)} onSave={saveWorkspace} onRemove={() => saveWorkspace(null)} />}
      {showSetup && !settingsOpen && <AgentSetupModal runner={runner} onChoose={(agent) => void chooseAgent(agent)} onDismiss={dismissSetup} />}
      {toast && <div className={panelOpen && !isHome ? 'toast toast-above-composer' : 'toast'} role="status">{toast}</div>}
    </div>
  </LocaleContext.Provider>;
}

const HANDOFF_PROMPT = 'Use the Notewii Local MCP tools. Get the next queued task; it includes the note\'s connected Relate context. Use get_note_context if you need more. Propose a note update that cites the ids of the decisions, evidence or checks that support it (citedNodeIds), explain the rationale, and record the outcome. Do not edit the note directly; leave the final change pending for human approval in Notewii.';
