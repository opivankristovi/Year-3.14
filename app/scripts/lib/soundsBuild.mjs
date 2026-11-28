/** Pure helpers for `sounds-fetch.mjs`: which Salamander zones to keep and how to trim them. No file or network access here. */

/** Seconds to keep for a sample whose root key is `key`, from a `[{ upToKey, seconds }]` table sorted by key. */
export function trimSecondsFor(key, table) {
  for (const row of table) if (key <= row.upToKey) return row.seconds;
  return table[table.length - 1].seconds;
}

/** Index of the first sample where either channel passes the threshold, or 0 when the sample is silent. */
export function findOnset(channels, threshold) {
  let first = Infinity;
  for (const ch of channels) {
    for (let i = 0; i < ch.length && i < first; i++) {
      if (Math.abs(ch[i]) > threshold) {
        first = i;
        break;
      }
    }
  }
  return first === Infinity ? 0 : first;
}

/**
 * Cut a stereo sample: drop the silence before the attack (keeping `lead` samples of lead-in), keep `seconds` of sound,
 * and fade the last `fadeSeconds` with a raised cosine so the cut never clicks. Returns new arrays.
 */
export function trimAndFade(channels, sampleRate, { seconds, fadeSeconds, lead, threshold }) {
  const onset = Math.max(0, findOnset(channels, threshold) - lead);
  const length = Math.min(Math.round(seconds * sampleRate), channels[0].length - onset);
  const fade = Math.min(Math.round(fadeSeconds * sampleRate), length);
  return channels.map((ch) => {
    const out = ch.slice(onset, onset + length);
    for (let i = 0; i < fade; i++) {
      const g = 0.5 * (1 + Math.cos((Math.PI * i) / fade)); // 1 -> 0
      out[length - fade + i] *= g;
    }
    return out;
  });
}

/** Largest absolute value across channels. */
export function peakOf(channels) {
  let p = 0;
  for (const ch of channels) for (let i = 0; i < ch.length; i++) p = Math.max(p, Math.abs(ch[i]));
  return p;
}

/** `A0v4_L` -> { note: 'A0', layer: 4, side: 'L' }, or null for any other sample name. */
export function parseSampleName(name) {
  const m = /^([A-G]#?-?\d+)v(\d+)_([LR])$/.exec(name);
  return m ? { note: m[1], layer: Number(m[2]), side: m[3] } : null;
}

/** File name for the shipped sample: root key and layer index, e.g. `k021-l0.ogg`. */
export const sampleFileName = (key, layerIndex) => `k${String(key).padStart(3, '0')}-l${layerIndex}.ogg`;
