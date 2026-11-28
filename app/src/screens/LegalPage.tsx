import privacyMd from '../legal/privacy.md?raw';
import termsMd from '../legal/terms.md?raw';
import { Markdown } from '../legal/markdown';

/** Placeholders are highlighted in dev builds only; `npm run check:legal` blocks a release that still has any. */
const HIGHLIGHT = import.meta.env.DEV;

function LegalDocument({ source, other }: { source: string; other: { href: string; label: string } }) {
  return (
    <article className="mx-auto flex max-w-3xl flex-col gap-4 p-6 text-base leading-relaxed text-text-muted">
      <Markdown source={source} highlight={HIGHLIGHT} />
      <p className="border-t border-border pt-4 text-sm">
        See also: <a href={other.href} className="text-accent underline underline-offset-2 hover:text-text">{other.label}</a>
      </p>
    </article>
  );
}

/** Route /privacy. */
export function PrivacyScreen() {
  return <LegalDocument source={privacyMd} other={{ href: '#/terms', label: 'Terms of Use' }} />;
}

/** Route /terms. */
export function TermsScreen() {
  return <LegalDocument source={termsMd} other={{ href: '#/privacy', label: 'Privacy Policy' }} />;
}

/** Two links to the legal pages, for footers and screens that sit near an account. */
export function LegalLinks({ className = '' }: { className?: string }) {
  const link = 'text-accent underline underline-offset-2 hover:text-text';
  return (
    <span className={className}>
      <a href="#/terms" className={link}>
        Terms of Use
      </a>
      {' · '}
      <a href="#/privacy" className={link}>
        Privacy Policy
      </a>
    </span>
  );
}
