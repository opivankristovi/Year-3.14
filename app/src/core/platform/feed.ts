/**
 * A tiny event feed that remembers what happened before anyone listened. The OS can hand the app a file or a link before
 * React has mounted its listener (and React's StrictMode mounts, unmounts and mounts again), so the first listener
 * receives everything buffered and later listeners get live items only.
 */
export interface Feed<T> {
  push(value: T): void;
  subscribe(cb: (value: T) => void): () => void;
}

export function createFeed<T>(): Feed<T> {
  const listeners = new Set<(v: T) => void>();
  let buffer: T[] = [];
  return {
    push(value) {
      if (listeners.size === 0) {
        buffer.push(value);
        return;
      }
      for (const l of [...listeners]) l(value);
    },
    subscribe(cb) {
      listeners.add(cb);
      if (buffer.length) {
        const early = buffer;
        buffer = [];
        for (const v of early) cb(v);
      }
      return () => void listeners.delete(cb);
    },
  };
}
