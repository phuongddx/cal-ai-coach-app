/**
 * The Today route (TD-01). The only file of the Today feature that touches the app's composition: the data
 * environment, the session store, the debug flags, the sync fan-out and the design ED-safe setter. It builds the
 * model's readers and hands them to `features/today` (standing-order rule 19).
 *
 * Launch arguments reach the app through the launch sequence (U-79): `--ccEDSafe` turns ED-safe mode on
 * there, so the route needs no switch of its own. Under `__DEV__` it still takes `coachcal://?seed=1`, which
 * seeds the demo persona once (SeedDataManager.ensureSeeded).
 */
import { dayKey } from '@coachcal/core';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useState } from 'react';

import { getSessionStore } from '../../data/auth';
import { createNativeHealthKitPort } from '../../data/health/healthKitNative';
import { createHealthKitService } from '../../data/health/healthKitService';
import { getDataEnvironment } from '../../data/environment';
import { DEMO_USER_ID, createSeedDataManager } from '../../data/repos/seedDataManager';
import { isOfflineFrom } from '../../data/sync/offlineState';
import { makeRuntimeSubscribe, notifyLocalMutation } from '../../data/sync/runtime';
import { useSyncState } from '../../data/binding';
import { getDebugFlags } from '../../debug/launchArgs';
import { setEdSafeMode } from '../../design';
import { TodayView } from '../../features/today/TodayView';
import { createTodayModel, type StepsReader, type TodayModel } from '../../features/today/todayModel';
import { createTodayReaders } from '../../features/today/todayReaders';
import { writeFirstRender } from '../../spike/firstRender';

function firstParam(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/**
 * TodayFlow.swift 29 hands the environment's real HealthKitService to TodayModel (whose Swift
 * default is the NoOp service). The route binds the same service over the native port. The
 * screen does not trigger the ask itself — U-76 removed the Steps card from the frames (the
 * recorded decision in parity-detail/today.md) — so the reader sits bound until the card
 * returns; a device without the native module keeps the em dash (never a permission prompt).
 */
function stepsReader(): StepsReader | null {
  try {
    return createHealthKitService({ native: createNativeHealthKitPort(), now: () => new Date() });
  } catch {
    return null;
  }
}

export default function TodayRoute() {
  const params = useLocalSearchParams<{ seed?: string }>();
  const seedParam = firstParam(params.seed);
  const sync = useSyncState();
  const [model, setModel] = useState<TodayModel | null>(null);

  // The launch flag; the launch sequence has applied it already, this keeps a route that mounts first safe.
  useEffect(() => {
    if (getDebugFlags().edSafe) setEdSafeMode(true);
  }, []);

  useEffect(() => {
    let mounted = true;
    let built: TodayModel | null = null;
    let released = false;
    // Disposes the model once, from whichever of the cleanup and the continuation gets there first: the
    // route can unmount before the environment resolves, and the model is built after that.
    const release = () => {
      if (built === null || released) return;
      released = true;
      built.dispose();
    };
    void (async () => {
      const environment = await getDataEnvironment();
      if (__DEV__ && seedParam === '1') {
        await createSeedDataManager(environment.db, { now: environment.now }).ensureSeeded();
        notifyLocalMutation();
      }
      built = createTodayModel({
        readers: createTodayReaders({
          db: environment.db,
          targets: environment.targets,
          tracking: environment.tracking,
          engagement: environment.engagement,
        }),
        addWater: (ml, day, owner, at) => environment.tracking.addWater(ml, day, owner, at),
        notify: notifyLocalMutation,
        subscribe: makeRuntimeSubscribe(),
        now: environment.now,
        ownerId: getSessionStore().getSession()?.user.id ?? DEMO_USER_ID,
        steps: stepsReader() ?? undefined,
      });
      await built.refresh();
      if (mounted) setModel(built);
      else release();
    })();
    return () => {
      mounted = false;
      release();
    };
  }, [seedParam]);

  useEffect(() => {
    writeFirstRender();
  }, []);

  const isOffline = useMemo(() => isOfflineFrom(sync.online, sync.lastStatus), [sync.online, sync.lastStatus]);

  if (model === null) return null;
  return (
    <TodayView
      model={model}
      isOffline={isOffline}
      onStartSetup={() => router.push('/onboarding')}
      onOpenDiary={(day) => router.push({ pathname: '/diary', params: { date: dayKey(day) } })}
    />
  );
}
