import { sessionStore } from '../session-store';
import { findLastIndex } from '../../shared/array';
import {
  MEDIA_SESSION_KEY,
  MEDIA_MAX_CANDIDATES,
  MEDIA_MAX_PER_TAB,
  MEDIA_RETENTION_MS,
  MediaSessionSchema,
  type MediaCandidate,
  type MediaSession,
} from '../schema';
import { mediaIdentity } from './detection';

/**
 * Firefox keeps each stored value as a native copy until a later garbage
 * collection, so rewriting a busy catalogue for every streamed segment grows
 * its memory without bound. Observation writes persist at most this often.
 */
const OBSERVATION_PERSIST_MS = 1000;
const MAX_SESSION_BYTES = 6 * 1024 * 1024;
const encoder = new TextEncoder();

/** `later` is for passive observations: kept in memory now, persisted within a second. */
type Write = boolean | 'later';

/** One writer owns the session catalogue. A worker restart restores its committed snapshot. */
export function createMediaCatalog() {
  let session: MediaSession | undefined;
  let committed = '';
  let persistedAt = 0;
  let deferred: ReturnType<typeof setTimeout> | undefined;
  let queue: Promise<unknown> = Promise.resolve();

  async function persist(state: MediaSession) {
    clearTimeout(deferred);
    deferred = undefined;
    const encoded = JSON.stringify(state);
    if (encoded === committed) return;
    await sessionStore.set({ [MEDIA_SESSION_KEY]: state });
    committed = encoded;
    persistedAt = Date.now();
  }

  function transact<T>(
    action: (state: MediaSession) => T | Promise<T>,
    write: Write = false,
  ): Promise<T> {
    const work = queue.then(async () => {
      if (!session) {
        const saved = await sessionStore.get(MEDIA_SESSION_KEY);
        const parsed = MediaSessionSchema.safeParse(saved[MEDIA_SESSION_KEY]);
        session = parsed.success
          ? parsed.data
          : { candidates: [], operations: [], contexts: [], keys: [] };
        committed = JSON.stringify(session);
      }
      if (!write) return structuredClone(await action(session));
      // Mutate a copy: failed persistence must not become visible as committed state.
      const next = structuredClone(session);
      const result = await action(next);
      prune(next);
      const validated = MediaSessionSchema.parse(next);
      const wait = persistedAt + OBSERVATION_PERSIST_MS - Date.now();
      if (write === 'later' && wait > 0) {
        // A failed deferred write stays uncommitted and is retried by the next one.
        deferred ??= setTimeout(() => {
          deferred = undefined;
          void transact(() => undefined, true).catch(() => undefined);
        }, wait);
      } else await persist(validated);
      session = validated;
      return result;
    });
    queue = work.catch(() => undefined);
    return work;
  }

  function prune(state: MediaSession) {
    const cutoff = Date.now() - MEDIA_RETENTION_MS;
    state.keys = state.keys.filter((key) => key.capturedAt >= cutoff).slice(-256);
    const activeIds = new Set(
      state.operations
        .filter(
          (operation) =>
            ['probing', 'ready', 'submitting', 'cancelling'].includes(operation.state) &&
            operation.createdAt >= cutoff,
        )
        .map((operation) => operation.candidateId),
    );
    const counts = new Map<number, number>();
    state.candidates = state.candidates
      .filter((item) => item.lastSeen >= cutoff || activeIds.has(item.id))
      .sort(
        (a, b) =>
          Number(activeIds.has(b.id)) - Number(activeIds.has(a.id)) || b.lastSeen - a.lastSeen,
      )
      .filter((item) => {
        const count = (counts.get(item.tabId) ?? 0) + 1;
        counts.set(item.tabId, count);
        return count <= MEDIA_MAX_PER_TAB;
      })
      .slice(0, MEDIA_MAX_CANDIDATES);
    const ids = new Set(state.candidates.map((item) => item.id));
    state.operations = state.operations.filter((operation) => ids.has(operation.candidateId));
    state.contexts = state.contexts
      .filter((context) => context.capturedAt >= cutoff)
      .sort((a, b) => b.capturedAt - a.capturedAt)
      .slice(0, 128);
    const bytes = () => encoder.encode(JSON.stringify(state)).byteLength;
    // Leave headroom inside the browser's 10 MB session quota for other extension data.
    while (bytes() > MAX_SESSION_BYTES) {
      if (state.contexts.length) {
        state.contexts.pop();
        continue;
      }
      const removable = findLastIndex(
        state.candidates,
        (item) =>
          !state.operations.some(
            (operation) =>
              operation.candidateId === item.id &&
              ['probing', 'ready', 'submitting', 'cancelling'].includes(operation.state),
          ),
      );
      if (removable < 0) break;
      const [removed] = state.candidates.splice(removable, 1);
      state.operations = state.operations.filter(
        (operation) => operation.candidateId !== removed?.id,
      );
    }
  }

  const observations = new Map<string, MediaCandidate>();
  let flush: Promise<void> | undefined;
  async function run<T>(
    action: (state: MediaSession) => T | Promise<T>,
    write: Write = false,
  ): Promise<T> {
    await flush;
    return transact(action, write);
  }
  function merge(existing: MediaCandidate, incoming: MediaCandidate) {
    const { id, firstSeen, lastSeen, title, pageUrl, frameUrl, context, input, kind, ranged } =
      existing;
    const newer = incoming.lastSeen >= lastSeen;
    const preferIncoming =
      (incoming.evidence === 'network') === (existing.evidence === 'network')
        ? newer
        : incoming.evidence === 'network';
    if (preferIncoming) Object.assign(existing, incoming);
    Object.assign(existing, {
      id,
      firstSeen,
      lastSeen: Math.max(lastSeen, incoming.lastSeen),
      title: newer ? incoming.title || title : title || incoming.title,
      pageUrl: newer ? incoming.pageUrl : pageUrl,
      frameUrl: newer ? incoming.frameUrl : frameUrl,
      context: newer ? (incoming.context ?? context) : (context ?? incoming.context),
      input: newer ? (incoming.input ?? input) : (input ?? incoming.input),
    });
    // One ranged response marks the whole file as a track the player streams.
    if (ranged || incoming.ranged) existing.ranged = true;
    if (existing.input?.manifests.length)
      existing.kind = existing.input === incoming.input ? incoming.kind : kind;
  }
  function observe(candidate: MediaCandidate): Promise<void> {
    const identity = mediaIdentity(candidate);
    const pending = observations.get(identity);
    if (pending) merge(pending, candidate);
    else observations.set(identity, structuredClone(candidate));
    flush ??= new Promise<void>((resolve) => setTimeout(resolve, 80)).then(async () => {
      const batch = new Map(observations);
      observations.clear();
      flush = undefined;
      await transact((state) => {
        for (const existing of state.candidates) {
          const key = mediaIdentity(existing);
          const candidate = batch.get(key);
          if (!candidate) continue;
          merge(existing, candidate);
          batch.delete(key);
          if (!batch.size) break;
        }
        for (const candidate of batch.values()) state.candidates.push(candidate);
      }, 'later');
    });
    return flush;
  }

  async function remove(tabId: number, candidateId?: string): Promise<void> {
    await run((state) => {
      state.candidates = state.candidates.filter(
        (item) => item.tabId !== tabId || (candidateId !== undefined && item.id !== candidateId),
      );
      if (!candidateId) state.keys = state.keys.filter((key) => key.tabId !== tabId);
      if (!candidateId) state.contexts = state.contexts.filter((item) => item.tabId !== tabId);
    }, true);
  }

  return { run, observe, remove };
}
export type MediaCatalog = ReturnType<typeof createMediaCatalog>;
