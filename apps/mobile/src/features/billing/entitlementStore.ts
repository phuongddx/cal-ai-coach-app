/**
 * The entitlement store (U-108): a module store over the one `GET /v1/entitlement` read, read with
 * `useSyncExternalStore` (the pattern of `design/edSafe.ts`). The state is `unknown` until the
 * first successful read, `ready` with the parsed response afterwards, `failed` after a read that
 * did not answer; a signed-out session is `unknown` again. Every figure the quota pill and the
 * Describe line draw comes from a `ready` response — the store never computes one, and a failed or
 * unknown read draws nothing.
 *
 * The client and the session reader are injected by the composition root
 * (`platform/appEnvironmentDeps.ts`): a feature module never reads process arguments and never
 * builds a live client itself (standing order 19). `refreshEntitlement()` is single-flight (one
 * request at a time; callers while one is in flight share its answer) and every read carries a
 * generation token, so the late answer of an older call — an answer that lands after a sign-out
 * reset the state — never wins.
 */
import { useSyncExternalStore } from 'react';

import type { EntitlementResponse } from '@coachcal/api-contract';

import type { EntitlementApi } from '../../data/api/entitlementClient';

export type EntitlementSnapshot =
  | { kind: 'unknown' }
  | { kind: 'ready'; response: EntitlementResponse }
  | { kind: 'failed' };

export type EntitlementStoreDeps = {
  /**
   * The client the composition root chose — or a factory, read at refresh time. The factory matters:
   * the composition root configures the store before the launch sequence has applied the launch
   * arguments, so a client built eagerly would be frozen on the no-flag choice.
   */
  api: EntitlementApi | null | (() => EntitlementApi | null);
  /** The session reader; null (signed out) holds the snapshot at `unknown`. */
  session: () => unknown;
};

let deps: EntitlementStoreDeps = { api: null, session: () => null };
let snapshot: EntitlementSnapshot = { kind: 'unknown' };
let generation = 0;
let inFlight: { promise: Promise<void> } | null = null;
const subscribers = new Set<() => void>();

/** Resolves the client for one read: the factory (if any) is the flags' answer right now. */
function currentApi(): EntitlementApi | null {
  const api = deps.api;
  return typeof api === 'function' ? api() : api;
}

function notify(): void {
  for (const listener of subscribers) listener();
}

function setSnapshot(next: EntitlementSnapshot): void {
  snapshot = next;
  notify();
}

/** The composition root configures the store once, before the first refresh. */
export function configureEntitlementStore(next: Partial<EntitlementStoreDeps>): void {
  deps = { ...deps, ...next };
}

function getSnapshot(): EntitlementSnapshot {
  return snapshot;
}

/** The snapshot without React (tests, non-view callers). Views read `useEntitlement`. */
export function entitlementSnapshot(): EntitlementSnapshot {
  return getSnapshot();
}

function subscribe(listener: () => void): () => void {
  subscribers.add(listener);
  return () => {
    subscribers.delete(listener);
  };
}

/**
 * One read of the entitlement, coalesced: a call while a read is in flight returns that read's
 * promise. A signed-out session resets the snapshot to `unknown` and raises the generation, so the
 * answer of a read that started before the sign-out is dropped when it finally lands.
 */
export function refreshEntitlement(): Promise<void> {
  if (deps.session() === null) {
    generation += 1;
    inFlight = null;
    setSnapshot({ kind: 'unknown' });
    return Promise.resolve();
  }
  if (inFlight) return inFlight.promise;
  const api = currentApi();
  if (!api) return Promise.resolve();
  const gen = generation + 1;
  generation = gen;
  const read = api.read();
  const promise: Promise<void> = (async () => {
    try {
      const response = await read;
      if (gen === generation) setSnapshot({ kind: 'ready', response });
    } catch {
      // A failed read is a state, not an error surface: the views draw nothing.
      if (gen === generation) setSnapshot({ kind: 'failed' });
    }
  })();
  inFlight = { promise };
  // Only this read's own lock is released: a newer refresh (after a sign-out reset) keeps its own.
  void promise.finally(() => {
    if (inFlight?.promise === promise) inFlight = null;
  });
  return promise;
}

/** The snapshot for the views; re-renders when a read settles or a reset lands. */
export function useEntitlement(): EntitlementSnapshot {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Test hook: back to the unconfigured, unknown store. */
export function resetEntitlementStoreForTests(): void {
  deps = { api: null, session: () => null };
  snapshot = { kind: 'unknown' };
  generation = 0;
  inFlight = null;
  subscribers.clear();
}
