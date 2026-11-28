import type { OnlineErrorCode } from '../types';

/** An error with a stable `code` the screens can switch on (see `onlineErrorCode` in core/index.ts). The message is safe to show. */
export class OnlineError extends Error {
  readonly code: OnlineErrorCode;
  constructor(code: OnlineErrorCode, message: string) {
    super(message);
    this.name = 'OnlineError';
    this.code = code;
  }
}
