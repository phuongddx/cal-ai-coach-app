/**
 * The profile route (ProfileFlow.swift): the stats snapshot over the data
 * environment, the settings push and the target-edit sheet presentation. This
 * is the only file of the feature that touches the data seams — it builds the
 * models' dependencies and hands them over (standing-order rule 19). The
 * route's tests live beside the screens in the feature, never under src/app.
 */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { Modal, StyleSheet, View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { sql } from 'drizzle-orm';

import { dayKey } from '@coachcal/core';

import { useTokens } from '../../design';

import { getSessionStore } from '../../data/auth';
import { createNativeHealthKitPort } from '../../data/health/healthKitNative';
import {
  createHealthKitService,
  HealthAuthorizationStatus,
  type HealthKitService,
} from '../../data/health/healthKitService';
import { getDataEnvironment } from '../../data/environment';
import { readAppSetting } from '../../data/repos/engagementRepository';
import { DEMO_USER_ID } from '../../data/repos/seedDataManager';
import { makeRuntimeSubscribe, notifyLocalMutation } from '../../data/sync/runtime';
import { BURN_ADD_BACK_SETTING_KEY } from '../../platform/storedFlags';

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

/**
 * PL-13: the stored burn-add-back read, bound where Swift reads the key
 * (`AppEnvironment.swift` 95-97 the property, 201 the init read, 311-314 the Settings
 * toggle binding). The HealthKit service answered the NoOp false until a route passed
 * `readBurnAddBack`; the flag's consumer is the budget math of a later unit (IN-01:
 * nothing reads it yet on either side), so the route binds the service once and reads
 * the flag through it on mount — the port of Swift's init read. The debug console's
 * Health line reads the same stored key for evidence.
 */
async function readBurnAddBack(): Promise<boolean> {
  const db = (await getDataEnvironment()).db;
  return (await readAppSetting(db, BURN_ADD_BACK_SETTING_KEY)) === '1';
}

/** The profile flow's HealthKit service over the real port, with the stored read; null without the native module. */
function profileHealthKitService(): HealthKitService | null {
  try {
    return createHealthKitService({ native: createNativeHealthKitPort(), now: () => new Date(), readBurnAddBack });
  } catch {
    return null;
  }
}

export default function ProfileRoute() {
  const router = useRouter();
  const { colors } = useTokens();
  const session = getSessionStore().getSession();
  const ownerId = session?.user.id ?? DEMO_USER_ID;
  // The account's name: the session carries no display name field (the
  // contract holds id, e-mail, providers), so the e-mail address is the name;
  // signed-out (demo) it stays empty and the card shows an em dash.
  const accountName = session?.user.email ?? '';
  const healthConnected = useMemo(() => readHealthConnected(), []);
  // The bound burn-add-back read of the mount (the comment on `readBurnAddBack`): the flag is
  // the app's stored state, displayed nowhere until the budget-math unit lands (IN-01).
  const [burnAddBackOn, setBurnAddBackOn] = useState<boolean | null>(null);
  const healthService = useMemo(() => profileHealthKitService(), []);
  useEffect(() => {
    let live = true;
    void (async () => {
      try {
        const on = (await healthService?.burnAddBackEnabled()) ?? false;
        if (live) setBurnAddBackOn(on);
      } catch {
        if (live) setBurnAddBackOn(false);
      }
    })();
    return () => {
      live = false;
    };
  }, [healthService]);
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
      {/* U-102: the sheet presents in a Modal, the way WeightTrendView presents the
          weight log sheet. The in-tree absolute overlay laid the sheet out from y=0 —
          the title under the status bar, the grabber over the Dynamic Island and the
          native tab bar over the sheet's foot (DB-05/u87, DB-05/u99). A Modal presents
          above the tab bar with its own layout; the sheet's content, model and Save
          path are as they were. */}
      <Modal
        visible={editingTargets && editModel !== null}
        transparent
        animationType="slide"
        onRequestClose={() => setEditingTargets(false)}
        testID="profile.targetEditModal"
      >
        {editingTargets && editModel !== null && (
          <View style={[styles.sheetBackdrop, { backgroundColor: colors.background }]}>
            <TargetEditSheet model={editModel} onDismiss={() => setEditingTargets(false)} />
          </View>
        )}
      </Modal>
    </View>
  );
}

const styles = StyleSheet.create({
  sheetBackdrop: { flex: 1, justifyContent: 'flex-end' },
});
