import { useEffect, useRef, useState } from 'react';
import { X } from 'lucide-react';
import { useT } from './i18n.js';

const KINDS = ['text', 'select', 'date', 'checkbox', 'relation'];

/** Adds a database property, or edits one: its name, type and options, or removes it. */
export function PropertyDialog({ property = null, onSave, onRemove, onClose }) {
  const t = useT();
  const dialogRef = useRef(null);
  const [name, setName] = useState(property?.name ?? '');
  const [kind, setKind] = useState(property?.kind ?? 'text');
  const [options, setOptions] = useState((property?.options ?? []).join(', '));
  const [confirming, setConfirming] = useState(false);
  // A native modal dialog keeps focus inside and the rest of the page inert.
  useEffect(() => { dialogRef.current?.showModal(); }, []);

  const optionList = [...new Set(options.split(',').map((item) => item.trim()).filter(Boolean))];
  const kindChanged = property !== null && property.kind !== kind;
  const optionLost = property?.kind === 'select' && kind === 'select' && property.options.some((option) => !optionList.includes(option));

  function submit(event) {
    event.preventDefault();
    onSave({ id: property?.id ?? `p${Date.now().toString(36)}`, name: name.trim(), kind, ...(kind === 'select' ? { options: optionList } : {}) });
  }

  return <dialog ref={dialogRef} className="property-dialog" aria-labelledby="property-dialog-title" onClose={onClose}
    onMouseDown={(event) => { if (event.target === event.currentTarget) event.currentTarget.close(); }}>
    <form onSubmit={submit}>
      <header><h2 id="property-dialog-title">{property ? t('editProperty') : t('addProperty')}</h2>
        <button className="icon-button" type="button" aria-label={t('close')} onClick={() => dialogRef.current?.close()}><X size={17} /></button></header>
      <label>{t('propertyName')}<input value={name} maxLength={60} required autoFocus onChange={(event) => setName(event.target.value)} /></label>
      <label>{t('propertyKind')}<select value={kind} onChange={(event) => setKind(event.target.value)}>
        {KINDS.map((item) => <option key={item} value={item}>{t(`kind_${item}`)}</option>)}
      </select></label>
      {kind === 'select' && <label>{t('selectOptions')}<input value={options} onChange={(event) => setOptions(event.target.value)} /></label>}
      {kindChanged && <p className="dialog-copy">{t('kindChangeHint')}{kind === 'select' && optionList.length === 0 ? ` ${t('optionsFromValuesHint')}` : ''}</p>}
      {optionLost && <p className="dialog-copy">{t('optionLostHint')}</p>}
      <div className="dialog-actions">
        {property && <button className="secondary-button danger-button" type="button" onClick={() => { if (confirming) onRemove(property.id); else setConfirming(true); }}>{confirming ? t('confirmRemoveProperty') : t('removeProperty')}</button>}
        <button className="primary-button" type="submit" disabled={!name.trim()}>{property ? t('save') : t('add')}</button>
      </div>
    </form>
  </dialog>;
}
