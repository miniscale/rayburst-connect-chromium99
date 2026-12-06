/** Abort APIs used by ky 2 but absent from Chromium 99. */
export function anySignal(signals: Iterable<AbortSignal>): AbortSignal {
  const sources = [...new Set(signals)];
  const controller = new AbortController();
  const alreadyAborted = sources.find((signal) => signal.aborted);
  if (alreadyAborted) {
    controller.abort(alreadyAborted.reason);
    return controller.signal;
  }
  const listeners = sources.map((signal) => {
    const listener = () => {
      controller.abort(signal.reason);
      for (const [source, handler] of listeners) source.removeEventListener('abort', handler);
    };
    return [signal, listener] as const;
  });
  for (const [signal, listener] of listeners)
    signal.addEventListener('abort', listener, { once: true });
  return controller.signal;
}

if (typeof AbortSignal.any !== 'function') {
  Object.defineProperty(AbortSignal, 'any', {
    value: anySignal,
    writable: true,
    configurable: true,
  });
}
if (typeof AbortSignal.prototype.throwIfAborted !== 'function') {
  Object.defineProperty(AbortSignal.prototype, 'throwIfAborted', {
    value: function throwIfAborted(this: AbortSignal) {
      if (this.aborted) throw this.reason;
    },
    writable: true,
    configurable: true,
  });
}
