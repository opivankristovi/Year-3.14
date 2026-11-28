import { describe, expect, it } from 'vitest';
import type { SessionResult } from '../types';
import { FakeClient, MemoryStore, RecordingSink, httpError } from './fakes';
import { MAX_BACKOFF_MS, backoffMs, buildSubmitBody, classifyInvokeError, createOutbox, shouldQueue, type SubmitRunBody } from './outbox';
import type { ReplayLog } from './scoring';

const log = { chartHash: 'h', mode: 'performance', hand: 'both', speedPct: 100, latencyOffsetMs: 0, scoringVersion: 1, events: [], controls: [] } as ReplayLog;

const result = (over: Partial<SessionResult> = {}): SessionResult => ({
  sessionId: 'run-1',
  songId: 's',
  chartHash: 'a'.repeat(64),
  mode: 'performance',
  hand: 'both',
  speedPct: 100,
  completed: true,
  score: 90,
  points: 12345,
  accuracy: 95.5,
  grade: 'A',
  maxCombo: 40,
  counts: { perfect: 30, great: 5, good: 2, miss: 1 },
  wrongNotes: 0,
  newBest: true,
  previousBest: null,
  xpGained: 10,
  levelBefore: 1,
  levelAfter: 1,
  achievements: [],
  ranked: true,
  uploadState: 'local',
  ...over,
});

describe('shouldQueue: only ranked completed runs', () => {
  it('queues a completed full-speed performance or rhythm run', () => {
    expect(shouldQueue(result())).toBe(true);
    expect(shouldQueue(result({ mode: 'rhythm', hand: 'left' }))).toBe(true);
  });
  it('skips practice, watch, other speeds, unfinished and assisted (ranked=false) runs', () => {
    expect(shouldQueue(result({ mode: 'melody' }))).toBe(false);
    expect(shouldQueue(result({ hand: 'watch' }))).toBe(false);
    expect(shouldQueue(result({ speedPct: 80 }))).toBe(false);
    expect(shouldQueue(result({ completed: false }))).toBe(false);
    expect(shouldQueue(result({ ranked: false }))).toBe(false);
  });
});

describe('buildSubmitBody', () => {
  it('follows the submit-run payload, with notes rounded to whole milliseconds', () => {
    const body = buildSubmitBody({ result: result(), log, playable: [{ pitch: 60, startMs: 100.4, durMs: 200.6 }], playedAt: Date.UTC(2026, 0, 2, 3, 4, 5) })!;
    expect(body).toMatchObject({
      clientRunId: 'run-1',
      chartHash: 'a'.repeat(64),
      hand: 'both',
      mode: 'performance',
      speedPct: 100,
      scoringVersion: 1,
      playedAt: '2026-01-02T03:04:05.000Z',
      notes: [{ pitch: 60, startMs: 100, durMs: 201 }],
      claimed: { score: 90, points: 12345, accuracy: 95.5, grade: 'A', maxCombo: 40, counts: { perfect: 30, great: 5, good: 2, miss: 1 } },
    });
    expect(body.log).toBe(log);
  });
  it('returns null for runs that must not be uploaded', () => {
    expect(buildSubmitBody({ result: result({ mode: 'melody' }), log, playable: [], playedAt: 0 })).toBeNull();
  });
});

describe('backoff and error classification', () => {
  it('doubles from 30 s and never passes one hour', () => {
    expect(backoffMs(1)).toBe(30_000);
    expect(backoffMs(2)).toBe(60_000);
    expect(backoffMs(3)).toBe(120_000);
    expect(backoffMs(30)).toBe(MAX_BACKOFF_MS);
    expect(MAX_BACKOFF_MS).toBe(3_600_000);
  });
  it('4xx is final, 5xx / 429 / 408 / network retry, 401 asks for a sign-in', async () => {
    expect((await classifyInvokeError(httpError(400, 'bad_hash', 'Hash mismatch'))).kind).toBe('final');
    expect(await classifyInvokeError(httpError(400, 'bad_hash', 'Hash mismatch'))).toMatchObject({ code: 'bad_hash', message: 'Hash mismatch', status: 400 });
    expect((await classifyInvokeError(httpError(500))).kind).toBe('retry');
    expect((await classifyInvokeError(httpError(503))).kind).toBe('retry');
    expect((await classifyInvokeError(httpError(429))).kind).toBe('retry');
    expect((await classifyInvokeError(httpError(408))).kind).toBe('retry');
    expect((await classifyInvokeError(httpError(401))).kind).toBe('auth');
    expect((await classifyInvokeError({ name: 'FunctionsFetchError', message: 'Failed to send' })).kind).toBe('retry');
  });
});

function setup() {
  const client = new FakeClient();
  client.session = { user: { id: 'u1' } };
  const store = new MemoryStore();
  const sink = new RecordingSink();
  const clock = { t: 1_000_000, online: true };
  const outbox = createOutbox({ store, sink, client: () => client, signedIn: async () => !!client.session, isOnline: () => clock.online, now: () => clock.t });
  const body = (id = 'run-1'): SubmitRunBody => buildSubmitBody({ result: result({ sessionId: id }), log, playable: [{ pitch: 60, startMs: 0, durMs: 100 }], playedAt: 0 })!;
  return { client, store, sink, clock, outbox, body };
}

describe('outbox sync', () => {
  it('sends a queued run, records the rank and empties the queue', async () => {
    const { client, store, sink, outbox, body } = setup();
    client.replies.set('submit-run', { data: { status: 'verified', runId: 'r', rank: 7 } });
    await outbox.enqueue(body());
    expect((await outbox.status()).queued).toBe(1);
    const sum = await outbox.sync();
    expect(sum).toEqual({ sent: 1, verified: 1, rejected: 0, flagged: 0 });
    expect(client.invokes).toHaveLength(1);
    expect(client.invokes[0]!.name).toBe('submit-run');
    expect((client.invokes[0]!.body as SubmitRunBody).clientRunId).toBe('run-1');
    expect(sink.last('run-1')).toMatchObject({ state: 'verified', detail: { rank: 7 } });
    expect(store.rows.size).toBe(0);
    const st = await outbox.status();
    expect(st).toMatchObject({ queued: 0, lastError: null });
    expect(st.lastSyncAt).not.toBeNull();
  });

  it('marks server-rejected and flagged runs and removes them from the queue', async () => {
    const { client, sink, outbox, body } = setup();
    client.replies.set('submit-run', (b) => ({ data: (b as SubmitRunBody).clientRunId === 'a' ? { status: 'rejected', reason: 'Score does not match' } : { status: 'flagged', reason: 'Timing looks inhuman' } }));
    await outbox.enqueue(body('a'));
    await outbox.enqueue(body('b'));
    const sum = await outbox.sync();
    expect(sum).toEqual({ sent: 2, verified: 0, rejected: 1, flagged: 1 });
    expect(sink.last('a')).toMatchObject({ state: 'rejected', detail: { reason: 'Score does not match' } });
    expect(sink.last('b')).toMatchObject({ state: 'flagged' });
  });

  it('a 4xx answer is final: the run is marked rejected with the reason and is not sent again', async () => {
    const { client, store, sink, outbox, body } = setup();
    client.replies.set('submit-run', { status: 400, code: 'hash_mismatch', message: 'The notes do not match the chart hash' });
    await outbox.enqueue(body());
    const sum = await outbox.sync();
    expect(sum.rejected).toBe(1);
    expect(sink.last('run-1')).toMatchObject({ state: 'rejected', detail: { reason: 'The notes do not match the chart hash' } });
    expect(store.rows.size).toBe(0);
    await outbox.sync();
    expect(client.invokes).toHaveLength(1);
  });

  it('a 5xx answer keeps the run, backs off exponentially, and a forced sync ignores the wait', async () => {
    const { client, store, clock, sink, outbox, body } = setup();
    client.replies.set('submit-run', { status: 503 });
    await outbox.enqueue(body());
    await outbox.sync();
    let row = store.rows.get('run-1')!;
    expect(row.attempts).toBe(1);
    expect(row.nextAttemptAt).toBe(clock.t + 30_000);
    expect(sink.last('run-1')!.state).toBe('queued');
    expect((await outbox.status()).lastError).toBeTruthy();

    clock.t += 10_000; // inside the back-off: not tried
    await outbox.sync();
    expect(client.invokes).toHaveLength(1);

    await outbox.sync({ force: true }); // "Send now"
    expect(client.invokes).toHaveLength(2);
    row = store.rows.get('run-1')!;
    expect(row.attempts).toBe(2);
    expect(row.nextAttemptAt).toBe(clock.t + 60_000);

    clock.t += 61_000;
    await outbox.sync();
    expect(client.invokes).toHaveLength(3);
    expect(store.rows.get('run-1')!.attempts).toBe(3);
  });

  it('a network failure retries and then succeeds; the stored result makes the resend idempotent', async () => {
    const { client, store, clock, outbox, body } = setup();
    // The server stores its answer by clientRunId, like submit-run does.
    const stored = new Map<string, unknown>();
    let serverSaw = 0;
    client.replies.set('submit-run', (b, n) => {
      const id = (b as SubmitRunBody).clientRunId;
      if (!stored.has(id)) {
        serverSaw++;
        stored.set(id, { status: 'verified', runId: 'r1', rank: 3 });
      }
      return n === 1 ? 'network' : { data: stored.get(id) }; // the first answer was lost on the way back
    });
    await outbox.enqueue(body());
    expect((await outbox.sync()).sent).toBe(0);
    expect(store.rows.size).toBe(1);
    clock.t += 31_000;
    const sum = await outbox.sync();
    expect(sum).toMatchObject({ sent: 1, verified: 1 });
    expect(serverSaw).toBe(1);
    expect(store.rows.size).toBe(0);
  });

  it('stops at the first failure so one outage does not hammer the server', async () => {
    const { client, outbox, body } = setup();
    client.replies.set('submit-run', 'network');
    await outbox.enqueue(body('a'));
    await outbox.enqueue(body('b'));
    await outbox.sync();
    expect(client.invokes).toHaveLength(1);
  });

  it('sends nothing while signed out, offline or when no service is configured, and keeps the runs', async () => {
    const { client, store, clock, outbox, body } = setup();
    client.replies.set('submit-run', { data: { status: 'verified' } });
    await outbox.enqueue(body());
    client.session = null;
    expect(await outbox.sync()).toEqual({ sent: 0, verified: 0, rejected: 0, flagged: 0 });
    client.session = { user: { id: 'u1' } };
    clock.online = false;
    await outbox.sync();
    expect(client.invokes).toHaveLength(0);
    expect(store.rows.size).toBe(1);

    const off = createOutbox({ store, sink: new RecordingSink(), client: () => null, signedIn: async () => true, isOnline: () => true, now: () => 0 });
    await off.sync();
    expect(client.invokes).toHaveLength(0);
  });

  it('shares one sync between concurrent callers', async () => {
    const { client, outbox, body } = setup();
    client.replies.set('submit-run', { data: { status: 'verified' } });
    await outbox.enqueue(body());
    const [a, b] = await Promise.all([outbox.sync(), outbox.sync()]);
    expect(a).toBe(b);
    expect(client.invokes).toHaveLength(1);
  });

  it('purge empties the queue and marks the runs local again', async () => {
    const { store, sink, outbox, body } = setup();
    await outbox.enqueue(body());
    await outbox.purge();
    expect(store.rows.size).toBe(0);
    expect(sink.last('run-1')!.state).toBe('local');
  });
});
