import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import { CloudOff, Gamepad2, IdCard, LogOut, Mail, MailCheck, RefreshCw, Trash2, WifiOff } from 'lucide-react';
import { core, onlineErrorCode, type OnlineAccount } from '../core';
import { Button, Dialog, EmptyState, Skeleton, TextField, useToasts, icSm } from '../components';
import { navigate } from '../shell/hashRouter';
import { formatDateTime } from '../shell/format';
import { useAccount, useNetwork, useOutbox } from '../shell/hooks';
import { LegalLinks } from './LegalPage';

const messageOf = (e: unknown, fallback: string) => (e instanceof Error && onlineErrorCode(e) ? e.message : fallback);

function Card({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-3 rounded-lg border border-border bg-surface p-5">
      <div>
        <h2 className="text-base font-semibold text-text">{title}</h2>
        {hint ? <p className="text-sm text-text-muted">{hint}</p> : null}
      </div>
      {children}
    </section>
  );
}

/* ------------------------------------------------------------------ signed out */

function SignIn({ network }: { network: boolean }) {
  const [email, setEmail] = useState('');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [busy, setBusy] = useState<'discord' | 'email' | null>(null);
  const [error, setError] = useState<{ field: 'email' | 'form'; text: string } | null>(null);

  const discord = async () => {
    setBusy('discord');
    setError(null);
    try {
      await core.online.signInWithDiscord(); // leaves the page; only returns if it could not start
    } catch (e) {
      setError({ field: 'form', text: messageOf(e, 'Could not start the Discord sign-in. Try again.') });
    }
    setBusy(null);
  };

  const submit = async (ev: FormEvent) => {
    ev.preventDefault();
    setBusy('email');
    setError(null);
    try {
      await core.online.signInWithEmail(email);
      setSentTo(email.trim());
    } catch (e) {
      const code = onlineErrorCode(e);
      setError({ field: code === 'invalid_email' ? 'email' : 'form', text: messageOf(e, 'The email could not be sent. Try again.') });
    }
    setBusy(null);
  };

  return (
    <div className="flex flex-col gap-4">
      {!network ? (
        <p role="status" className="flex items-center gap-2 rounded-md border border-border bg-surface-raised p-3 text-sm text-text-muted">
          <WifiOff {...icSm} /> You are offline. Connect to the internet to sign in. Your runs are still saved here.
        </p>
      ) : null}
      <Card title="Sign in to compete" hint="You only need an account to post verified leaderboard runs. Offline practice and local scores work without one.">
        <Button size="lg" icon={Gamepad2} loading={busy === 'discord'} isDisabled={!network || busy === 'email'} onPress={() => void discord()}>
          Sign in with Discord
        </Button>
        <p className="text-xs text-text-muted">We ask Discord for your name and email only.</p>
      </Card>

      <Card title="Or get a link by email" hint="No password: we email you a one-time link.">
        {sentTo ? (
          <div role="status" className="flex flex-col gap-2">
            <p className="flex items-center gap-2 text-sm text-text">
              <MailCheck {...icSm} className="text-success" /> Check your inbox.
            </p>
            <p className="break-words text-sm text-text-muted">We sent a sign-in link to {sentTo}. It works once and expires soon. Open it on this computer.</p>
            <div>
              <Button variant="ghost" onPress={() => setSentTo(null)}>
                Use a different email
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void submit(e)} className="flex flex-col gap-3" noValidate>
            <TextField
              label="Email address"
              type="email"
              autoComplete="email"
              value={email}
              onChange={(v) => {
                setEmail(v);
                if (error?.field === 'email') setError(null);
              }}
              isInvalid={error?.field === 'email'}
              errorMessage={error?.field === 'email' ? error.text : undefined}
              placeholder="you@example.com"
            />
            <div>
              <Button type="submit" variant="secondary" icon={Mail} loading={busy === 'email'} isDisabled={!network || busy === 'discord'}>
                Email me a link
              </Button>
            </div>
          </form>
        )}
        {error?.field === 'form' ? (
          <p role="alert" className="text-sm text-danger">
            {error.text}
          </p>
        ) : null}
      </Card>
    </div>
  );
}

/* ------------------------------------------------------------------ signed in */

function Outbox({ network }: { network: boolean }) {
  const status = useOutbox();
  const toasts = useToasts();
  const [busy, setBusy] = useState(false);
  if (!status) return <Skeleton variant="row" />;

  const send = async () => {
    setBusy(true);
    try {
      const s = await core.online.sync({ force: true });
      if (s.sent === 0) toasts.push({ kind: 'info', title: status.queued ? 'Nothing was accepted yet' : 'Nothing to send' });
      else toasts.push({ kind: 'success', title: `Sent ${s.sent} ${s.sent === 1 ? 'run' : 'runs'}`, body: `${s.verified} verified${s.flagged ? `, ${s.flagged} under review` : ''}${s.rejected ? `, ${s.rejected} not accepted` : ''}` });
    } catch {
      toasts.push({ kind: 'danger', title: 'Could not send', body: 'Try again in a moment.' });
    }
    setBusy(false);
  };

  return (
    <Card title="Upload queue" hint="Ranked runs are sent in the background and checked by the server.">
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-text-muted">Waiting to send</dt>
        <dd className="tabular-nums text-text">{status.queued}</dd>
        <dt className="text-text-muted">Last sent</dt>
        <dd className="text-text">{status.lastSyncAt ? formatDateTime(status.lastSyncAt) : 'Not yet'}</dd>
      </dl>
      {status.lastError ? (
        <p role="alert" className="text-sm text-danger">
          Last try failed: {status.lastError} It will try again automatically.
        </p>
      ) : null}
      <div>
        <Button variant="secondary" icon={RefreshCw} loading={busy} isDisabled={!network} onPress={() => void send()}>
          Send now
        </Button>
        {!network ? <span className="ml-3 text-xs text-text-muted">Offline: runs are kept and sent when you are back online.</span> : null}
      </div>
    </Card>
  );
}

function SignedIn({ account, network }: { account: OnlineAccount; network: boolean }) {
  const toasts = useToasts();
  const [name, setName] = useState(account.displayName);
  const [nameError, setNameError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [out, setOut] = useState<'device' | 'everywhere' | null>(null);
  const [delOpen, setDelOpen] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [delError, setDelError] = useState<string | undefined>();
  const [deleting, setDeleting] = useState(false);

  useEffect(() => setName(account.displayName), [account.displayName]);

  const save = async (ev: FormEvent) => {
    ev.preventDefault();
    setSaving(true);
    setNameError(null);
    try {
      const a = await core.online.rename(name);
      setName(a.displayName);
      toasts.push({ kind: 'success', title: 'Name saved', body: a.displayName });
    } catch (e) {
      setNameError(messageOf(e, 'The name could not be saved. Try again.'));
    }
    setSaving(false);
  };

  const signOut = async (everywhere: boolean) => {
    setOut(everywhere ? 'everywhere' : 'device');
    try {
      await core.online.signOut(everywhere);
      toasts.push({ kind: 'info', title: everywhere ? 'Signed out everywhere' : 'Signed out' });
    } catch (e) {
      toasts.push({ kind: 'warning', title: 'Signed out on this device', body: messageOf(e, '') || undefined });
    }
    setOut(null);
  };

  const remove = async () => {
    if (confirmText !== 'DELETE') {
      setDelError('Type DELETE in capital letters to confirm.');
      return;
    }
    setDeleting(true);
    setDelError(undefined);
    try {
      await core.online.deleteAccount();
      setDelOpen(false);
      setConfirmText('');
      toasts.push({ kind: 'success', title: 'Account deleted', body: 'Your plays and progress on this device are untouched.' });
    } catch (e) {
      setDelError(messageOf(e, 'The account could not be deleted. Nothing was changed.'));
    }
    setDeleting(false);
  };

  return (
    <div className="flex flex-col gap-4">
      {!network ? (
        <p role="status" className="flex items-center gap-2 rounded-md border border-border bg-surface-raised p-3 text-sm text-text-muted">
          <WifiOff {...icSm} /> You are offline. Changes that need the server are paused.
        </p>
      ) : null}

      <Card title="Display name" hint="Shown on leaderboards. 3 to 24 characters, and unique.">
        <p className="break-words text-sm text-text-muted">
          Signed in as <span className="font-semibold text-text">{account.displayName}</span>
          {account.email ? <span className="break-all"> · {account.email}</span> : null}
        </p>
        <form onSubmit={(e) => void save(e)} className="flex flex-col gap-3 sm:flex-row sm:items-end" noValidate>
          <TextField
            label="Display name"
            value={name}
            onChange={(v) => {
              setName(v);
              setNameError(null);
            }}
            maxLength={24}
            autoComplete="nickname"
            isInvalid={!!nameError}
            errorMessage={nameError ?? undefined}
          />
          <Button type="submit" className="shrink-0 whitespace-nowrap" loading={saving} isDisabled={!network || name.trim() === account.displayName || !name.trim()}>
            Save name
          </Button>
        </form>
      </Card>

      <Card title="Progress">
        <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
          <dt className="text-text-muted">Level</dt>
          <dd className="tabular-nums text-text">{account.level}</dd>
          <dt className="text-text-muted">XP on the server</dt>
          <dd className="tabular-nums text-text">{account.xp.toLocaleString('en-US')}</dd>
          <dt className="text-text-muted">Steam</dt>
          <dd className="text-text">{account.steamLinked ? 'Linked' : 'Available in the Steam version'}</dd>
        </dl>
      </Card>

      <Outbox network={network} />

      <Card title="Sign out">
        <div className="flex flex-wrap gap-2">
          <Button variant="secondary" icon={LogOut} loading={out === 'device'} isDisabled={out !== null} onPress={() => void signOut(false)}>
            Sign out
          </Button>
          <Button variant="ghost" loading={out === 'everywhere'} isDisabled={out !== null} onPress={() => void signOut(true)}>
            Sign out everywhere
          </Button>
        </div>
        <p className="text-xs text-text-muted">“Everywhere” also ends the sessions on your other devices. Runs waiting to send stay on this device.</p>
      </Card>

      <section aria-label="Delete account" className="flex flex-col gap-3 rounded-lg border border-danger p-5">
        <div>
          <h2 className="text-base font-semibold text-danger">Delete account</h2>
          <p className="text-sm text-text-muted">Removes your online account, leaderboard runs, replays and server-side XP. This cannot be undone.</p>
        </div>
        <div>
          <Button variant="danger" icon={Trash2} isDisabled={!network} onPress={() => setDelOpen(true)}>
            Delete my account
          </Button>
        </div>
      </section>

      <Dialog
        variant="destructive"
        isOpen={delOpen}
        onOpenChange={(o) => {
          setDelOpen(o);
          if (!o) {
            setConfirmText('');
            setDelError(undefined);
          }
        }}
        title="Delete your account?"
        description="This permanently wipes your online profile, leaderboard placements, uploaded replays and server XP. Your local MIDI library, personal bests and offline progress stay untouched on this machine."
        confirmLabel="Delete account"
        submitting={deleting}
        error={delError}
        onConfirm={() => void remove()}
      >
        <TextField label="Type DELETE to confirm" value={confirmText} onChange={setConfirmText} autoComplete="off" autoFocus />
      </Dialog>
    </div>
  );
}

/* ------------------------------------------------------------------ the screen */

/** S24: optional account for leaderboards. Route /account. */
export default function AccountScreen() {
  const account = useAccount();
  const network = useNetwork();

  if (!core.online.configured()) {
    return (
      <div className="flex min-h-full items-center justify-center p-6">
        <EmptyState
          icon={CloudOff}
          title="Online features are off in this build"
          description="Accounts, leaderboards and the daily challenge need an online service, which this build does not include. Everything else works, and your progress is saved on this device."
          action={<Button onPress={() => navigate('/profile')}>Back to profile</Button>}
        />
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-col gap-4 p-6">
      <div className="flex items-center gap-3">
        <IdCard size={28} strokeWidth={1.5} aria-hidden="true" className="text-text-muted" />
        <h2 className="text-xl font-semibold text-text">{account ? 'Your account' : 'Account'}</h2>
      </div>
      {account === undefined ? (
        <div aria-busy="true" aria-label="Loading account" className="flex flex-col gap-3">
          <Skeleton variant="tile" />
          <Skeleton variant="tile" />
        </div>
      ) : account ? (
        <SignedIn account={account} network={network} />
      ) : (
        <SignIn network={network} />
      )}
      <p className="text-xs text-text-muted">
        <LegalLinks />
      </p>
    </div>
  );
}
