// What happens to row values when a database's properties change: a new type converts what it
// can, and values that no longer fit (or belong to a removed property) are dropped.

const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const trueWords = new Set(['true', 'yes', '1', 'x', '✓', 'はい', '完了', 'done']);

/** One value as text, so that every other type can be reached from it. */
function asText(property, value, titleOf) {
  if (property.kind === 'relation') return value.map(titleOf).filter(Boolean).join(', ');
  if (property.kind === 'checkbox') return value ? 'true' : 'false';
  return String(value);
}

export function convertValue(from, to, value, { titleOf, idOfTitle }) {
  if (value === null || value === undefined) return null;
  if (from.kind === to.kind) return to.kind === 'select' && !to.options.includes(value) ? null : value;
  const text = asText(from, value, titleOf).trim();
  if (!text) return null;
  switch (to.kind) {
    case 'text': return text.slice(0, 500);
    case 'select': return to.options.includes(text) ? text : null;
    case 'date': return datePattern.test(text) ? text : null;
    case 'checkbox': return trueWords.has(text.toLowerCase()) || null;
    case 'relation': {
      const ids = text.split(',').map((title) => idOfTitle(title.trim())).filter(Boolean);
      return ids.length ? [...new Set(ids)].slice(0, 20) : null;
    }
    default: return null;
  }
}

/** A property turned into a select without options takes them from the values already in its column. */
export function optionsFromValues(from, rows, titleOf, limit) {
  const texts = rows.filter((row) => Object.hasOwn(row.values, from.id)).map((row) => row.values[from.id])
    .map((value) => asText(from, value, titleOf).trim()).filter((text) => text && text.length <= 60);
  return [...new Set(texts)].slice(0, limit);
}
