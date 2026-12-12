import { useEffect, useRef, useState } from 'react';
import { FolderCode, FolderOpen, X } from 'lucide-react';
import { useT } from './i18n.js';

export const folderName = (path) => path?.split(/[\\/]/).filter(Boolean).at(-1) ?? '';

/** The workspace page that a page, database or row sits in: itself or the closest one above it. */
export function workspaceOf(item, notes, databases) {
  let current = item?.databaseId ? databases.find((database) => database.id === item.databaseId) : item;
  for (let steps = 0; current && steps < 100; steps += 1) {
    if (current.workspacePath) return current;
    const { parentId } = current;
    current = parentId ? notes.find((note) => note.id === parentId) : null;
  }
  return null;
}

/** The board shown at the top of a workspace page. */
export const boardOf = (page, databases) => (page?.workspacePath ? databases.find((database) => database.board && database.parentId === page.id) ?? null : null);

/** Topbar button on a top-level page: pick its folder, or show the one it has. */
export function WorkspaceToggle({ page, onOpen }) {
  const t = useT();
  if (!page || page.databaseId || page.parentId) return null;
  return <button className={`button button-lock${page.workspacePath ? ' button-lock-on' : ''}`} type="button" aria-haspopup="dialog" title={page.workspacePath ?? t('setWorkspaceHint')} onClick={onOpen}>
    <FolderCode size={15} /><span>{page.workspacePath ? folderName(page.workspacePath) : t('setWorkspace')}</span>
  </button>;
}

/** Choose a folder in the system dialog or type its path. `onSave` resolves to a falsy value when it was refused. */
export function WorkspaceDialog({ page = null, onChoose, onSave, onRemove, onClose }) {
  const t = useT();
  const dialogRef = useRef(null);
  const chooseRef = useRef(null);
  const [path, setPath] = useState(page?.workspacePath ?? '');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { dialogRef.current?.showModal(); chooseRef.current?.focus(); }, []);

  async function attempt(action) {
    setBusy(true);
    setError('');
    try { await action(); } catch (requestError) { setError(requestError.message); }
    setBusy(false);
  }
  const choose = () => attempt(async () => { const chosen = await onChoose(); if (chosen) setPath(chosen); });
  const submit = (event) => { event.preventDefault(); void attempt(() => onSave(path.trim())); };

  return <dialog ref={dialogRef} className="property-dialog" aria-labelledby="workspace-dialog-title" onClose={onClose}>
    <form onSubmit={submit}>
      <header><h2 id="workspace-dialog-title">{page ? t('workspaceFolder') : t('newWorkspace')}</h2>
        <button className="icon-button" type="button" aria-label={t('close')} onClick={() => dialogRef.current?.close()}><X size={17} /></button></header>
      <p className="dialog-copy">{t('workspaceHint')}</p>
      <button ref={chooseRef} className="secondary-button" type="button" disabled={busy} onClick={() => void choose()}><FolderOpen size={16} /> {t('chooseFolder')}</button>
      <label>{t('folderPath')}<input value={path} maxLength={1024} spellCheck={false} autoCapitalize="off" autoCorrect="off" placeholder="/Users/you/project" onChange={(event) => setPath(event.target.value)} /></label>
      {error && <p className="dialog-error" role="alert">{error}</p>}
      <p className="dialog-copy">{t('workspacePrivacy')}</p>
      <div className="dialog-actions">
        {page?.workspacePath && <button className="secondary-button danger-button" type="button" disabled={busy} onClick={() => void attempt(onRemove)}>{t('removeWorkspace')}</button>}
        <button className="primary-button" type="submit" disabled={busy || !path.trim()}>{t('useFolder')}</button>
      </div>
    </form>
  </dialog>;
}
