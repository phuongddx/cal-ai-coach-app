/**
 * The profile route (ProfileFlow.swift): the stats snapshot over the data
 * environment, the settings push and the target-edit sheet presentation. This
 * is the only file of the feature that touches the data seams — it builds the
 * models' dependencies and hands them over (standing-order rule 19). The
 * route's tests live beside the screens in the feature, never under src/app.
 */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { sql } from 'drizzle-orm';

import { dayKey } from '@coachcal/core';

import { getSessionStore } from '../../data/auth';
import { createNativeHealthKitPort } from '../../data/health/healthKitNative';
import { HealthAuthorizationStatus } from '../../data/health/healthKitService';
import { getDataEnvironment } from '../../data/environment';
import { DEMO_USER_ID } from '../../data/repos/seedDataManager';
import { makeRuntimeSubscribe, notifyLocalMutation } from '../../data/sync/runtime';

import { ProfileView } from '../../features/profile/ProfileView';
import { createProfileModel, type ProfileStats } from '../../features/profile/profileModel';
import { createTargetEditModel } from '../../features/profile/targetEditModel';
import { TargetEditSheet } from '../../features/profile/TargetEditSheet';

/**
 * The stats query bundle (ProfileModel's ValueObservation tracking closure):
 * the latest target, the member-since date (MIN updated_at), the latest weight
 * and the 30-day logged-days count.
 */
async function loadStats(ownerId: string, monthStart: string): Promise<ProfileStats> {
  const env = await getDataEnvironment();
  const target = await env.targets.activeTarget(ownerId);
  const memberSinceRows = await env.db.all<{ since: string | null }>(
    sql`SELECT MIN(updated_at) AS since FROM user_targets WHERE user_id = ${ownerId}`,
  );
  const weightRows = await env.db.all<{ kg: number }>(
    sql`SELECT kg FROM weight_logs WHERE user_id = ${ownerId} ORDER BY day DESC, created_at DESC LIMIT 1`,
  );
  const loggedRows = await env.db.all<{ n: number }>(
    sql`SELECT COUNT(DISTINCT date(created_at, 'localtime')) AS n FROM diary_entries
        WHERE deleted_at IS NULL AND user_id = ${ownerId} AND date(created_at, 'localtime') >= ${monthStart}`,
  );
  const since = memberSinceRows[0]?.since ?? null;
  return {
    target,
    latestKg: weightRows[0]?.kg ?? null,
    daysLogged: Number(loggedRows[0]?.n ?? 0),
    memberSince: since === null ? null : new Date(since),
  };
}

/**
 * The real Apple Health connection status: the step type's authorization. A
 * device without the native module reads as not connected (the honest value —
 * never a permission prompt).
 */
function readHealthConnected(): boolean {
  try {
    return (
      createNativeHealthKitPort().authorizationStatusFor('HKQuantityTypeIdentifierStepCount') ===
      HealthAuthorizationStatus.sharingAuthorized
    );
  } catch {
    return false;
  }
}

export default function ProfileRoute() {
  const router = useRouter();
  const session = getSessionStore().getSession();
  const ownerId = session?.user.id ?? DEMO_USER_ID;
  // The account's name: the session carries no display name field (the
  // contract holds id, e-mail, providers), so the e-mail address is the name;
  // signed-out (demo) it stays empty and the card shows an em dash.
  const accountName = session?.user.email ?? '';
  const healthConnected = useMemo(() => readHealthConnected(), []);
  const model = useMemo(() => {
    const now = () => new Date();
    const monthStart = dayKey(new Date(now().getTime() - 29 * 24 * 60 * 60 * 1000));
    return createProfileModel({
      ownerId,
      now,
      loadStats: () => loadStats(ownerId, monthStart),
      subscribe: makeRuntimeSubscribe(),
    });
  }, [ownerId]);
  useEffect(() => {
    void model.refresh();
    return () => model.dispose();
  }, [model]);
  // NativeTabs mounts every tab at launch (lazyByDefault: false), so this route mounted with an
  // empty store and the mount refresh alone kept the em dashes on screen (U-77h). The model
  // refreshes on every sync-runtime signal — Save goal reaches it through notifyLocalMutation —
  // and here on focus, which also covers a write that fired no signal.
  useFocusEffect(
    useCallback(() => {
      void model.refresh();
    }, [model]),
  );
  // The stats snapshot seam (U-84): subscribe and read the replaced object. A bare `model.stats`
  // read never re-renders (no subscription) and freezes on EMPTY_STATS under the React Compiler,
  // which memoizes it on the model (U-77f: every figure an em dash, "Goal weight" disabled).
  const stats = useSyncExternalStore(model.subscribe, model.getSnapshot);

  const [editingTargets, setEditingTargets] = useState(false);
  const target = stats.target;
  const editModel = useMemo(
    () =>
      target === null
        ? null
        : createTargetEditModel({
            initial: target,
            now: () => new Date(),
            saveTarget: async (saved) => {
              (await getDataEnvironment()).targets.saveTarget(saved);
              notifyLocalMutation();
            },
          }),
    [target],
  );

  return (
    <View style={{ flex: 1 }}>
      <ProfileView
        stats={stats}
        // Display-only entitlement state: Phase 3 is Free-only and no RN module
        // keeps a stored entitlement yet (see findings/U-41.md).
        planName="Free"
        accountName={accountName}
        healthConnected={healthConnected}
        onEditTargets={target === null ? null : () => setEditingTargets(true)}
        onOpenSettings={() => router.push('/settings')}
      />
      {editingTargets && editModel !== null && (
        <View style={{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 }}>
          <TargetEditSheet model={editModel} onDismiss={() => setEditingTargets(false)} />
        </View>
      )}
    </View>
  );
}
