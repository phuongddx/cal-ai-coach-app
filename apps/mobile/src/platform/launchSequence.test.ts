import type { Session } from '../data/auth/types';
import { DEMO_USER_ID } from '../data/repos/seedDataManager';
import { DEFAULT_DEBUG_FLAGS, flagsFromArguments, type DebugFlags } from '../debug/launchArgs';
import { runLaunchSequence, targetOwners, type LaunchDeps } from './launchSequence';

const SESSION = { user: { id: 'user-1' } } as unknown as Session;

function makeDeps(overrides: Partial<Omit<LaunchDeps, 'flags'>> & { flags?: Partial<DebugFlags> } = {}) {
  const calls: string[] = [];
  const { flags, ...rest } = overrides;
  const deps: LaunchDeps = {
    loadLaunchArguments: async () => {
      calls.push('arguments');
      return [];
    },
    applyLaunchArguments: () => undefined,
    flags: () => ({ ...DEFAULT_DEBUG_FLAGS, ...flags }),
    loadSession: async () => {
      calls.push('session');
      return null;
    },
    readStoredEdSafe: async () => {
      calls.push('flag');
      return false;
    },
    setEdSafeMode: (value) => calls.push(`edSafe:${value}`),
    hasTarget: async () => {
      calls.push('target');
      return false;
    },
    startDataBinding: () => {
      calls.push('binding');
      return () => calls.push('stop');
    },
    wipeLocalData: async () => {
      calls.push('wipe');
    },
    refreshNotifications: async () => {
      calls.push('notifications');
    },
    ...rest,
  };
  return { deps, calls };
}

describe('launch sequence (PL-01)', () => {
  it('loads the session, reads the stored flag, reads the target, then starts the data binding', async () => {
    const { deps, calls } = makeDeps();
    await runLaunchSequence(deps);
    expect(calls).toEqual(['arguments', 'session', 'flag', 'edSafe:false', 'target', 'binding', 'notifications']);
  });

  it('starts the data binding (which starts the sync triggers) exactly once', async () => {
    const startDataBinding = jest.fn(() => () => undefined);
    const { deps } = makeDeps({ startDataBinding });
    await runLaunchSequence(deps);
    expect(startDataBinding).toHaveBeenCalledTimes(1);
  });

  it('applies the stored ED-safe mode, and the --ccEDSafe flag forces it on', async () => {
    const stored = makeDeps({ readStoredEdSafe: async () => true });
    expect((await runLaunchSequence(stored.deps)).edSafe).toBe(true);
    expect(stored.calls).toContain('edSafe:true');

    const forced = makeDeps({ flags: { edSafe: true } });
    expect((await runLaunchSequence(forced.deps)).edSafe).toBe(true);
    expect(forced.calls).toContain('edSafe:true');

    const neither = makeDeps();
    expect((await runLaunchSequence(neither.deps)).edSafe).toBe(false);
  });

  it('reads the target for the demo persona, and also for the session user once signed in', async () => {
    const hasTarget = jest.fn(async () => true);
    const signedOut = makeDeps({ hasTarget });
    expect((await runLaunchSequence(signedOut.deps)).hasTargets).toBe(true);
    expect(hasTarget).toHaveBeenLastCalledWith([DEMO_USER_ID]);

    const signedIn = makeDeps({ hasTarget, loadSession: async () => SESSION });
    const result = await runLaunchSequence(signedIn.deps);
    expect(result.session).toBe(SESSION);
    expect(hasTarget).toHaveBeenLastCalledWith([DEMO_USER_ID, 'user-1']);
    expect(targetOwners(SESSION)).toEqual([DEMO_USER_ID, 'user-1']);
  });

  it('keeps launching when the keychain, the flag or the target read fails', async () => {
    const { deps, calls } = makeDeps({
      loadSession: async () => {
        throw new Error('keychain');
      },
      readStoredEdSafe: async () => {
        throw new Error('db');
      },
      hasTarget: async () => {
        throw new Error('db');
      },
    });
    const result = await runLaunchSequence(deps);
    expect(result).toMatchObject({ session: null, edSafe: false, hasTargets: false });
    expect(calls).toEqual(['arguments', 'edSafe:false', 'binding', 'notifications']);
  });

  it('marks onboarding pending only for --ccSeedNoTargets (Swift: DEBUG and no seeded targets)', async () => {
    expect((await runLaunchSequence(makeDeps().deps)).onboardingPending).toBe(false);
    expect((await runLaunchSequence(makeDeps({ flags: { seedNoTargets: true } }).deps)).onboardingPending).toBe(true);
  });

  it('wipes the local data first under --ccFreshStart, as Swift removes the database files', async () => {
    const { deps, calls } = makeDeps({ flags: { freshStart: true } });
    await runLaunchSequence(deps);
    expect(calls).toEqual(['arguments', 'wipe', 'session', 'flag', 'edSafe:false', 'target', 'binding', 'notifications']);
  });

  it('still opens the gate when the --ccFreshStart wipe fails (Swift never hangs on this path)', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const { deps, calls } = makeDeps({
      flags: { freshStart: true },
      wipeLocalData: async () => {
        throw new Error('disk');
      },
    });
    const result = await runLaunchSequence(deps);
    expect(calls).toEqual(['arguments', 'session', 'flag', 'edSafe:false', 'target', 'binding', 'notifications']);
    expect(result).toMatchObject({ session: null, hasTargets: false });
    expect(warn).toHaveBeenCalledTimes(1);
    warn.mockRestore();
  });

  it('calls the notification refresh once, after the data binding started (PL-10)', async () => {
    const { deps, calls } = makeDeps();
    await runLaunchSequence(deps);
    expect(calls.filter((call) => call === 'notifications')).toHaveLength(1);
    expect(calls.indexOf('notifications')).toBeGreaterThan(calls.indexOf('binding'));
  });

  it('keeps launching when the notification refresh rejects or throws; the failure is logged', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    for (const refreshNotifications of [
      async () => {
        throw new Error('center');
      },
      () => {
        throw new Error('sync throw');
      },
    ]) {
      const { deps, calls } = makeDeps({ refreshNotifications });
      const result = await runLaunchSequence(deps);
      expect(result).toMatchObject({ session: null, hasTargets: false });
      expect(calls).toContain('binding');
    }
    await new Promise((resolve) => setImmediate(resolve));
    expect(warn).toHaveBeenCalledTimes(2);
    expect(unhandled).not.toHaveBeenCalled();
    process.off('unhandledRejection', unhandled);
    warn.mockRestore();
  });

  it('does not wait for the notification refresh: a slow center never keeps the gate closed', async () => {
    const never = jest.fn(() => new Promise<void>(() => undefined));
    const { deps } = makeDeps({ refreshNotifications: never });
    const result = await runLaunchSequence(deps);
    expect(never).toHaveBeenCalledTimes(1);
    expect(result.hasTargets).toBe(false);
  });

  it('returns the data binding stop function', async () => {
    const { deps, calls } = makeDeps();
    (await runLaunchSequence(deps)).stop();
    expect(calls.at(-1)).toBe('stop');
  });

  it('reads the process arguments once, applies them, and then reads the flags (PL-05)', async () => {
    const order: string[] = [];
    let live: DebugFlags = { ...DEFAULT_DEBUG_FLAGS };
    const loadLaunchArguments = jest.fn(async () => {
      order.push('load');
      return ['/path/CoachCal', '--ccEDSafe'];
    });
    const applyLaunchArguments = jest.fn((argv: readonly string[]) => {
      order.push('apply');
      live = { ...live, ...flagsFromArguments(argv) };
    });
    const { deps } = makeDeps({
      loadLaunchArguments,
      applyLaunchArguments,
      flags: undefined,
      readStoredEdSafe: async () => {
        order.push('stored');
        return false;
      },
    });
    deps.flags = () => {
      order.push('flags');
      return live;
    };
    const result = await runLaunchSequence(deps);
    expect(loadLaunchArguments).toHaveBeenCalledTimes(1);
    expect(applyLaunchArguments).toHaveBeenCalledWith(['/path/CoachCal', '--ccEDSafe']);
    expect(order.slice(0, 3)).toEqual(['load', 'apply', 'flags']);
    expect(order.indexOf('stored')).toBeGreaterThan(order.indexOf('apply'));
    expect(result.edSafe).toBe(true);
  });

  it('keeps the stored ED-safe mode when the arguments do not mention it, and --ccEDSafe forces it on', async () => {
    const stored = makeDeps({ readStoredEdSafe: async () => true, loadLaunchArguments: async () => ['/path/CoachCal'] });
    expect((await runLaunchSequence(stored.deps)).edSafe).toBe(true);

    const forced = makeDeps({
      readStoredEdSafe: async () => false,
      flags: { edSafe: true },
      loadLaunchArguments: async () => ['/path/CoachCal', '--ccEDSafe'],
    });
    expect((await runLaunchSequence(forced.deps)).edSafe).toBe(true);
  });

  it('keeps launching when the argument reader fails (an old build has no native module)', async () => {
    const { deps, calls } = makeDeps({
      loadLaunchArguments: async () => {
        throw new Error('native');
      },
    });
    const result = await runLaunchSequence(deps);
    expect(result).toMatchObject({ session: null, edSafe: false });
    expect(calls).toEqual(['session', 'flag', 'edSafe:false', 'target', 'binding', 'notifications']);
  });
});
