import { browser } from 'wxt/browser';

/** Worker-local fallback: private media data is never written to persistent storage. */
export function createVolatileSession() {
  let data: Record<string, unknown> = {};
  return {
    async get(keys: string | string[]): Promise<Record<string, unknown>> {
      return structuredClone(
        Object.fromEntries(
          (typeof keys === 'string' ? [keys] : keys)
            .filter((key) => Object.hasOwn(data, key))
            .map((key) => [key, data[key]]),
        ),
      );
    },
    async set(values: Record<string, unknown>): Promise<void> {
      const next = structuredClone({ ...data, ...values });
      if (new TextEncoder().encode(JSON.stringify(next)).byteLength > 10 * 1024 * 1024)
        throw new Error('Volatile media storage quota exceeded');
      data = next;
    },
  };
}

const volatile = createVolatileSession();
/** Old Chromium loses passive discoveries when the worker stops, rather than leaking them to disk. */
export const sessionStore = {
  get: (keys: string | string[]) =>
    browser.storage.session ? browser.storage.session.get(keys) : volatile.get(keys),
  set: (values: Record<string, unknown>) =>
    browser.storage.session ? browser.storage.session.set(values) : volatile.set(values),
};
