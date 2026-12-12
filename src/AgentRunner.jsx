import { useCallback, useEffect, useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { useLocale, useT } from './i18n.js';

export const agentLabels = { codex: 'Codex', claude: 'Claude Code' };
const mcpCommand = 'codex mcp add notewii-local -- npx -y notewii mcp';

/** Polls the local agent runner. Faster while an agent is working so its output stays fresh. */
export function useAgentRunner(api) {
  const [runner, setRunner] = useState(null);
  const [runnerError, setRunnerError] = useState('');
  const refreshRunner = useCallback(async () => {
    try {
      setRunner(await api('/api/runner'));
      setRunnerError('');
    } catch (requestError) {
      setRunnerError(requestError.message);
    }
  }, [api]);
  const running = runner?.run.state === 'running';
  useEffect(() => {
    void refreshRunner();
    const timer = window.setInterval(() => void refreshRunner(), running ? 1500 : 5000);
    return () => window.clearInterval(timer);
  }, [refreshRunner, running]);
  return { runner, runnerError, refreshRunner, setRunner };
}

/** Which model an agent runs with. The empty choice leaves it to the agent's own default. */
export function ModelPicker({ runner, agent, onChoose, className }) {
  const t = useT();
  return <select className={className} aria-label={t('model')} title={t('model')} value={runner.model[agent] ?? ''} disabled={runner.run.state === 'running'}
    onChange={(event) => onChoose(agent, event.target.value || null)}>
    <option value="">{t('defaultModel')}</option>
    {runner.models[agent].map((model) => <option key={model.id} value={model.id}>{model.label}</option>)}
  </select>;
}

function useEscape(onClose) {
  useEffect(() => {
    const onKey = (event) => { if (event.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
}

/** Shown once, while no agent has been chosen. Escape hides it until the next visit. */
export function AgentSetupModal({ runner, onChoose, onDismiss }) {
  const t = useT();
  const firstButton = useRef(null);
  useEscape(onDismiss);
  useEffect(() => { firstButton.current?.focus(); }, []);
  const installed = Object.keys(agentLabels).filter((id) => runner?.available[id]);
  return <div className="dialog-scrim dialog-scrim-center" role="presentation">
    <section className="settings-dialog" role="dialog" aria-modal="true" aria-labelledby="agent-setup-title">
      <header><div className="dialog-title"><span className="sparkle-mark"><Sparkles size={16} /></span><h2 id="agent-setup-title">{t('setupTitle')}</h2></div></header>
      <p className="dialog-copy">{t('agentHint')}</p>
      {!runner.supported ? <p className="dialog-copy">{t('windowsUnsupported')}</p> : installed.length === 0 ? <p className="dialog-copy">{t('agentsMissing')}</p> : null}
      <div className="dialog-actions">
        {installed.map((id, index) => <button key={id} ref={index === 0 ? firstButton : undefined} className="primary-button" type="button" onClick={() => onChoose(id)}>{t('useAgent', { agent: agentLabels[id] })}</button>)}
        <button ref={installed.length === 0 ? firstButton : undefined} className="secondary-button" type="button" onClick={() => onChoose('off')}>{t('notNow')}</button>
      </div>
    </section>
  </div>;
}

/** Settings live in a dialog opened from the sidebar: language and the local agent. */
export function SettingsDialog({ runner, runnerError, onChoose, onChooseModel, onAutoApply, onLocale, onCopyHandoff, onClose, children }) {
  const t = useT();
  const locale = useLocale();
  useEscape(onClose);
  const options = [...Object.keys(agentLabels), 'off'];
  return <div className="dialog-scrim dialog-scrim-center" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section className="settings-dialog" role="dialog" aria-modal="true" aria-label={t('settings')}>
      <header><h2>{t('settings')}</h2><button className="icon-button" type="button" onClick={onClose} aria-label={t('closeSettings')}><X size={17} /></button></header>
      <div className="settings-section"><h3>{t('language')}</h3><div className="segmented-control">
        <button type="button" className={locale === 'en' ? 'selected' : ''} onClick={() => onLocale('en')}>English</button>
        <button type="button" className={locale === 'ja' ? 'selected' : ''} onClick={() => onLocale('ja')}>日本語</button>
      </div></div>
      <div className="settings-section"><h3>{t('agentSection')}</h3>
        {!runner ? <p className="dialog-copy">{runnerError || t('loadingSettings')}</p> : <>
          <div className="segmented-control">
            {options.map((id) => {
              const missing = id !== 'off' && !runner.available[id];
              return <button key={id} type="button" className={runner.setting === id ? 'selected' : ''} disabled={missing || runner.run.state === 'running'}
                title={missing ? (runner.supported ? t('notFound') : t('windowsUnsupported')) : undefined} onClick={() => onChoose(id)}>{id === 'off' ? t('off') : agentLabels[id]}</button>;
            })}
          </div>
          <p className="dialog-copy">{t('agentHint')}</p>
          {agentLabels[runner.setting] && <label className="settings-field"><span>{t('model')}</span><ModelPicker runner={runner} agent={runner.setting} onChoose={onChooseModel} /></label>}
          <label className="settings-check"><input type="checkbox" checked={runner.autoApply} onChange={(event) => onAutoApply(event.target.checked)} /><span>{t('autoApply')}<small>{t('autoApplyHint')}</small></span></label>
        </>}
      </div>
      {children}
      <div className="settings-section"><h3>MCP</h3>
        <p className="dialog-copy">{t('ownSession')}</p>
        <code className="settings-code">{mcpCommand}</code>
        <button className="text-button" type="button" onClick={onCopyHandoff}>{t('copyHandoff')}</button>
      </div>
    </section>
  </div>;
}
