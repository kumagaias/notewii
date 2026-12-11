import { useEffect, useState } from 'react';
import { useT } from './i18n.js';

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

export function useTypeName() {
  const t = useT();
  return (type) => t(`type_${type}`);
}

export function ImpactPreview({ noteId, version }) {
  const t = useT();
  const { data, error } = useInsight(`/api/notes/${encodeURIComponent(noteId)}/impact`, version);
  if (error) return <p className="muted-copy" role="alert">{error}</p>;
  if (!data || data.notes.length === 0) return null;
  return <div className="impact-preview">
    <strong>{t('impactTitle')}</strong>
    <ul>{data.notes.map((item) => <li key={item.id}>{item.title}</li>)}</ul>
  </div>;
}
