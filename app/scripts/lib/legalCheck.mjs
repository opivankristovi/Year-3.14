/** The release gate for the legal pages: finds {{PLACEHOLDER}} markers that have not been filled in. */
export const ALLOWED_PLACEHOLDERS = ['{{LEGAL_NAME}}', '{{CONTACT_EMAIL}}', '{{COUNTRY}}', '{{EFFECTIVE_DATE}}'];

/** Every `{{` occurrence in `text` (a full {{NAME}} when well formed, else the stray text), with its 1-based line. */
export function findPlaceholders(text) {
  const found = [];
  text.split(/\r?\n/).forEach((line, i) => {
    for (const m of line.matchAll(/\{\{[^}\n]*\}?\}?|\{\{/g)) found.push({ line: i + 1, text: m[0] });
  });
  return found;
}

/** Same as findPlaceholders, but only the ones that are not one of the four known placeholders (typos like {{COUNTRY}). */
export function findUnknownPlaceholders(text) {
  return findPlaceholders(text).filter((p) => !ALLOWED_PLACEHOLDERS.includes(p.text));
}
