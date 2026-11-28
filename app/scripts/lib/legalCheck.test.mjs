import { describe, expect, it } from 'vitest';
import { findPlaceholders, findUnknownPlaceholders } from './legalCheck.mjs';

describe('legal placeholder check', () => {
  it('finds every {{ placeholder with its line, so the production gate can fail', () => {
    expect(findPlaceholders('ok line\nMail {{CONTACT_EMAIL}} now\n{{COUNTRY}} and {{LEGAL_NAME}}')).toEqual([
      { line: 2, text: '{{CONTACT_EMAIL}}' },
      { line: 3, text: '{{COUNTRY}}' },
      { line: 3, text: '{{LEGAL_NAME}}' },
    ]);
  });
  it('finds nothing in finished text', () => {
    expect(findPlaceholders('Run by Acme Ltd, Sweden. Contact hi@example.com')).toEqual([]);
  });
  it('catches malformed markers too', () => {
    expect(findPlaceholders('broken {{COUNTRY} here').length).toBe(1);
    expect(findUnknownPlaceholders('broken {{COUNTRY} and {{COUNTRY}} and {{OTHER}}').map((p) => p.text)).toEqual(['{{COUNTRY}', '{{OTHER}}']);
  });
});
