import { useEffect, useRef, useState } from 'react';
import { ArrowUp, ChevronDown, ChevronUp, FolderCode, Sparkles, Square, X } from 'lucide-react';
import { ModelPicker, agentLabels } from './AgentRunner.jsx';
import { Markdown } from './Markdown.jsx';
import { useT } from './i18n.js';

/**
 * The local agent panel: a plain chat. Each message becomes a queued task for the open note and
 * starts the chosen agent on this device; its proposals still wait for approval.
 */
export function AgentPanel({ runner, tasks, pages, note, folder, onOpen, onSend, onStop, onChooseAgent, onChooseModel, onOpenSettings, onClose }) {
  const t = useT();
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  const endRef = useRef(null);
  const run = runner?.run;
  const enabled = Boolean(runner?.setting && runner.setting !== 'off' && runner.available[runner.setting]);
  const running = run?.state === 'running';
  // Tasks arrive newest first. Finished ones are the conversation; queued or running ones are the queue.
  const ordered = [...(tasks ?? [])].reverse();
  const isWaiting = (task) => task.status === 'queued' || task.status === 'in_progress';
  const history = ordered.filter((task) => !isWaiting(task)).slice(-6);
  const waiting = ordered.filter(isWaiting);
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'end' }); }, [run?.output]);

  async function submit(event) {
    event.preventDefault();
    const message = text.trim();
    if (!message || !note || sending) return;
    setSending(true);
    if (await onSend(message)) setText('');
    setSending(false);
  }

  return <aside className="ai-panel" aria-label={t('agentTitle')}>
    <header className="ai-header">
      <div className="ai-title"><span className="ai-icon"><Sparkles size={16} /></span><div><strong>{t('agentTitle')}</strong><small>{enabled ? agentLabels[runner.setting] : t('agentOff')}</small></div></div>
      <button className="icon-button" type="button" aria-label={t('closePanel')} onClick={onClose}><X size={17} /></button>
    </header>
    <div className="ai-messages" aria-live="polite">
      {(!run || run.state === 'idle') && history.length === 0 && <p className="ai-empty">{t('askAbout')}</p>}
      {history.map((task) => <div className="ai-user-message" key={task.id}><p>{task.prompt}</p><small>{t(`status_${task.status}`)}</small>
        {task.created.map(({ kind, id }) => ({ kind, id, page: pages.find((page) => page.id === id) })).filter(({ page }) => page)
          .map(({ kind, id, page }) => <button key={id} className="text-button" type="button" onClick={() => onOpen({ kind, id })}>{t('open', { title: page.title || t('untitled') })}</button>)}
      </div>)}
      {run && run.state !== 'idle' && <article className="ai-answer">
        <div className="ai-answer-label">{agentLabels[run.agent] ?? 'Agent'}<span>{t(`runState_${run.state}`)}</span></div>
        {run.output.trim() ? <Markdown className="ai-answer-text markdown" text={run.output.trim()} /> : <p className="ai-empty">{running ? t('working') : t('noReply')}</p>}
        {run.log?.trim() && <details className="ai-log"><summary>{t('details')}</summary><pre>{run.log.trim().split('\n').slice(-40).join('\n')}</pre></details>}
      </article>}
      <div ref={endRef} />
    </div>
    <div className="ai-composer-wrap">
      {waiting.length > 0 && <div className="ai-queue">
        <button className="ai-queue-toggle" type="button" aria-expanded={queueOpen} onClick={() => setQueueOpen(!queueOpen)}>
          {t('queue')} <span>{t('waiting', { count: waiting.length })}</span>{queueOpen ? <ChevronUp size={14} /> : <ChevronDown size={14} />}
        </button>
        {queueOpen && <ul className="ai-queue-list">
          {waiting.map((task) => <li key={task.id}><p>{task.prompt}</p><span className={`status-tag status-${task.status.replaceAll('_', '-')}`}>{t(`status_${task.status}`)}</span></li>)}
        </ul>}
      </div>}
      {runner && !Object.values(runner.available).some(Boolean) && <p className="ai-hint">{t('noAgentInstalled')} <button className="text-button" type="button" onClick={onOpenSettings}>{t('settings')}</button></p>}
      {folder && enabled && <p className="ai-folder"><FolderCode size={14} /> {t(runner.autoApply ? 'folderWrite' : 'folderRead', { folder })}</p>}
      <form className="ai-composer" onSubmit={submit}>
        <textarea aria-label={t('messageLabel')} value={text} maxLength={2400} rows={3} disabled={!note || note.confidential}
          placeholder={note?.confidential ? t('confidentialChat') : note ? t('chatPlaceholder', { title: note.title }) : t('openNoteFirst')}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => { if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) submit(event); }} />
        <div className="ai-composer-row">
          <select className="agent-picker" aria-label={t('agentPicker')} value={enabled ? runner.setting : ''} disabled={!runner || running}
            onChange={(event) => onChooseAgent(event.target.value)}>
            {!enabled && <option value="" disabled>{t('chooseAgent')}</option>}
            {Object.entries(agentLabels).map(([id, label]) => <option key={id} value={id} disabled={!runner?.available[id]}>{label}{runner?.available[id] ? '' : ` (${t('notInstalled')})`}</option>)}
          </select>
          {enabled && <ModelPicker className="agent-picker model-picker" runner={runner} agent={runner.setting} onChoose={onChooseModel} />}
          <div className="ai-composer-actions">
            {running && <button className="stop-button" type="button" aria-label={t('stop')} title={t('stop')} onClick={onStop}><Square size={12} /></button>}
            <button className="send-button" type="submit" aria-label={t('send')} title={t('send')} disabled={!note || note.confidential || !text.trim() || sending || !enabled}><ArrowUp size={16} /></button>
          </div>
        </div>
      </form>
    </div>
  </aside>;
}
