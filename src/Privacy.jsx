import { useState } from 'react';
import { Lock, LockOpen, X } from 'lucide-react';
import { useT } from './i18n.js';

/** Topbar toggle: mark the open page or database as confidential (never sent to the agent). */
export function ConfidentialToggle({ item, onChange }) {
  const t = useT();
  if (!item) return null;
  const inherited = item.confidential && !item.markedConfidential;
  const label = inherited ? t('confidentialInherited') : item.markedConfidential ? t('confidentialOn') : t('confidentialOff');
  return <button className={`button button-lock${item.confidential ? ' button-lock-on' : ''}`} type="button" aria-pressed={item.markedConfidential} disabled={inherited}
    title={inherited ? t('confidentialInheritedHint') : t('confidentialHint')} onClick={() => onChange(!item.markedConfidential)}>
    {item.confidential ? <Lock size={15} /> : <LockOpen size={15} />}<span>{label}</span>
  </button>;
}

/** Shown on a confidential page. */
export function ConfidentialNotice({ item }) {
  const t = useT();
  if (!item?.confidential) return null;
  return <p className="confidential-notice"><Lock size={14} /> {t('confidentialNotice')}</p>;
}

/** Settings: the person's own sensitive terms, and what is detected without them. */
export function PrivacySettings({ terms, onAdd, onRemove }) {
  const t = useT();
  const [value, setValue] = useState('');
  async function submit(event) {
    event.preventDefault();
    const clean = value.trim();
    if (clean.length < 2) return;
    if (await onAdd(clean)) setValue('');
  }
  return <div className="settings-section"><h3>{t('privacySection')}</h3>
    <p className="dialog-copy">{t('privacyHint')}</p>
    <form className="term-form" onSubmit={submit}>
      <input value={value} maxLength={120} aria-label={t('addTerm')} placeholder={t('termPlaceholder')} onChange={(event) => setValue(event.target.value)} />
      <button className="secondary-button" type="submit" disabled={value.trim().length < 2}>{t('addTerm')}</button>
    </form>
    {terms.length > 0 && <ul className="term-list">{terms.map((term) => <li key={term.id}>
      <span>{term.value}</span>
      <button className="icon-button" type="button" aria-label={t('removeTerm', { term: term.value })} onClick={() => onRemove(term.id)}><X size={14} /></button>
    </li>)}</ul>}
    <p className="dialog-copy">{t('privacyDetected')}</p>
  </div>;
}
