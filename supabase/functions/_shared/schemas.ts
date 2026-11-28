/** zod schemas for every function's request body. Limits here are part of the security checklist (the README (Online features)). */
import { z } from 'zod';
import { HttpError } from './http.ts';

export const MAX_NOTES = 20_000;
export const MAX_EVENTS = 200_000;
export const MAX_CONTROLS = 2_000;
export const MAX_SUBMIT_BYTES = 2 * 1024 * 1024;
export const MAX_REPLAY_GZIP_BYTES = 1024 * 1024;

const hex64 = z.string().regex(/^[0-9a-f]{64}$/, 'must be 64 lowercase hex characters');
const ms = z.number().finite().min(-120_000).max(7_200_000);

export const noteSchema = z.object({
  pitch: z.number().int().min(0).max(127),
  startMs: z.number().finite().min(0).max(7_200_000),
  durMs: z.number().finite().min(0).max(7_200_000),
});

const eventSchema = z.object({
  t: ms,
  pitch: z.number().int().min(0).max(127),
  down: z.boolean(),
  vel: z.number().finite().min(0).max(127),
});

const controlSchema = z.discriminatedUnion('kind', [
  z.object({ atEvent: z.number().int().min(0), kind: z.literal('speed'), pct: z.number().int().min(10).max(200) }),
  z.object({ atEvent: z.number().int().min(0), kind: z.literal('seek'), toMs: ms, sweptTo: ms.optional() }),
]);

const rankedMode = z.enum(['rhythm', 'performance']);
const hand = z.enum(['left', 'right', 'both']);

export const replayLogSchema = z.object({
  chartHash: hex64,
  mode: rankedMode,
  hand,
  speedPct: z.number().int().min(10).max(200),
  latencyOffsetMs: z.number().finite().min(-2000).max(2000),
  scoringVersion: z.number().int().min(1),
  events: z.array(eventSchema).max(MAX_EVENTS),
  controls: z.array(controlSchema).max(MAX_CONTROLS).default([]),
});

const count = z.number().int().min(0).max(MAX_NOTES);

export const submitRunSchema = z.object({
  clientRunId: z.uuid(),
  chartHash: hex64,
  hand,
  mode: rankedMode,
  speedPct: z.number().int().min(10).max(200),
  appVersion: z.string().regex(/^[0-9A-Za-z.+_-]{1,32}$/),
  scoringVersion: z.number().int().min(1),
  playedAt: z.iso.datetime({ offset: true }),
  notes: z.array(noteSchema).min(1).max(MAX_NOTES),
  log: replayLogSchema,
  claimed: z.object({
    score: z.number().int().min(0).max(100),
    points: z.number().int().min(0),
    accuracy: z.number().min(0).max(100),
    grade: z.enum(['S', 'A', 'B', 'C', 'D']),
    maxCombo: count,
    counts: z.object({ perfect: count, great: count, good: count, miss: count }),
  }),
});
export type SubmitRunBody = z.infer<typeof submitRunSchema>;

export const steamLinkSchema = z.object({
  ticket: z.string().regex(/^[0-9a-fA-F]{2,8192}$/, 'must be the hex-encoded ticket'),
});

export const deleteAccountSchema = z.object({ confirm: z.literal('DELETE') });

/** Parses `data` or throws a 400 listing which fields are wrong (paths and messages only: never the submitted values). */
export function parseBody<S extends z.ZodType>(schema: S, data: unknown): z.infer<S> {
  const r = schema.safeParse(data);
  if (r.success) return r.data;
  const issues = r.error.issues.slice(0, 10).map((i) => ({ path: i.path.join('.'), message: i.message }));
  throw new HttpError(400, 'invalid_request', 'The request body is not valid.', {}, { issues });
}
