import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import privacyMd from './privacy.md?raw';
import termsMd from './terms.md?raw';
import { Markdown, PLACEHOLDERS, parseMarkdown, safeHref } from './markdown';
import { findUnknownPlaceholders } from '../../scripts/lib/legalCheck.mjs';

const html = (src: string, highlight = false) => renderToStaticMarkup(<Markdown source={src} highlight={highlight} />);

describe('parseMarkdown', () => {
  it('reads headings, paragraphs, lists and tables, and drops HTML comments', () => {
    const blocks = parseMarkdown('<!-- note\nmore -->\n# Title\n\nHello\nworld\n\n- a\n- b\n\n1. one\n2. two\n\n| H1 | H2 |\n| --- | --- |\n| x | y |\n');
    expect(blocks).toEqual([
      { type: 'heading', level: 1, text: 'Title' },
      { type: 'paragraph', text: 'Hello world' },
      { type: 'list', ordered: false, items: ['a', 'b'] },
      { type: 'list', ordered: true, items: ['one', 'two'] },
      { type: 'table', head: ['H1', 'H2'], rows: [['x', 'y']] },
    ]);
  });
});

describe('Markdown rendering is safe', () => {
  it('escapes raw HTML instead of injecting it', () => {
    const out = html('<script>alert(1)</script> and <img src=x onerror=alert(1)>');
    expect(out).not.toContain('<script');
    expect(out).not.toContain('<img');
    expect(out).toContain('&lt;script&gt;');
  });
  it('only follows http(s), mailto and in-app links', () => {
    expect(safeHref('https://example.com')).toBe('https://example.com');
    expect(safeHref('mailto:a@b.co')).toBe('mailto:a@b.co');
    expect(safeHref('#/privacy')).toBe('#/privacy');
    expect(safeHref('javascript:alert(1)')).toBeNull();
    expect(safeHref('data:text/html,x')).toBeNull();
    const out = html('[bad](javascript:alert(1)) [good](https://example.com)');
    expect(out).not.toContain('javascript:');
    expect(out).toContain('href="https://example.com"');
  });
  it('renders bold, italic and code', () => {
    expect(html('**b** *i* `c`')).toContain('<strong>b</strong> <em>i</em> <code');
  });
  it('highlights placeholders only when asked', () => {
    expect(html('Mail {{CONTACT_EMAIL}}')).not.toContain('<mark');
    expect(html('Mail {{CONTACT_EMAIL}}', true)).toContain('data-placeholder');
  });
});

describe('the legal documents', () => {
  it('use only the four known placeholders (no typos)', () => {
    expect(findUnknownPlaceholders(privacyMd)).toEqual([]);
    expect(findUnknownPlaceholders(termsMd)).toEqual([]);
    for (const text of [privacyMd, termsMd]) for (const m of text.matchAll(/\{\{[A-Z_]+\}\}/g)) expect(PLACEHOLDERS).toContain(m[0]);
  });
  it('render without throwing and carry the required content', () => {
    expect(html(privacyMd)).toContain('Privacy Policy');
    for (const p of ['Supabase', 'Resend', 'Discord', 'Cloudflare', 'Valve', 'Sentry']) expect(privacyMd).toContain(p);
    expect(termsMd.trimStart().startsWith('<!--')).toBe(true);
    expect(termsMd.toLowerCase()).toContain('lawyer');
    expect(html(termsMd)).toContain('Terms of Use');
    expect(privacyMd).not.toContain('Polar');
    expect(termsMd.toLowerCase()).not.toContain('refund');
  });
});
