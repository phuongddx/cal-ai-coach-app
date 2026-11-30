/**
 * The Profile route's stats refresh (src/app/(tabs)/profile.tsx). Two seams have to hold for the
 * figures to reach the screen. The snapshot seam (U-84, U-77f): the route reads the figures through
 * `useSyncExternalStore(model.subscribe, model.getSnapshot)` — a bare `model.stats` read is
 * memoized on the model under the React Compiler and freezes on EMPTY_STATS. The refresh seam
 * (U-77h): NativeTabs mounts every tab at launch (`lazyByDefault: false`), so the route mounts with
 * an empty store while the first target is still on its way; the mount refresh alone keeps the em
 * dashes on screen forever. The model therefore takes the sync runtime's re-read signal (the same
 * one TodayModel takes — Swift's ValueObservation trigger), refreshes on every signal and on focus,
 * and disposes its subscription on unmount. The test lives here, not under src/app, where every
 * file is a route. It mounts the real model over a controlled data environment: the mount refresh
 * reads an empty store, then the test writes the target and fires the signal (or the sheet's save,
 * which is what `notifyLocalMutation` drives) and the rows must follow without a relaunch. The
 * presentation case (U-102): tapping edit presents the sheet's stand-in inside a Modal, the way
 * every other sheet (WeightTrendView's weight log) is presented — never the in-tree overlay.
 */
import { act, fireEvent, render, screen, within } from '@testing-library/react-native';

type RouteTarget = { dailyKcal: number; goalWeightKg: number };
type RouteStats = { target: RouteTarget | null; latestKg: number | null };
type SheetModel = { adjustKcal: (delta: number) => void; save: () => Promise<unknown> };

// The store the mocked data environment reads: null until a test writes the target.
let mockStoredTarget: RouteTarget | null;
const mockSavedTargets: RouteTarget[] = [];
const mockRuntimeListeners = new Set<() => void>();
let mockFocusEffect: (() => void) | null = null;

/** What `notifyLocalMutation` and the tests fire: the sync runtime's re-read signal. */
function fireRuntimeSignal(): void {
  for (const listener of [...mockRuntimeListeners]) listener();
}

/** Lets the un-awaited continuations run: the refresh's reads, the notify, the setState. */
async function flush(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

jest.mock('expo-router', () => ({
  useRouter: () => ({ push: jest.fn() }),
  // The real effect fires when the tab gains focus; the test captures and invokes it.
  useFocusEffect: (effect: () => void) => {
    mockFocusEffect = effect;
  },
}));
jest.mock('../../../data/auth', () => ({ getSessionStore: () => ({ getSession: () => null }) }));
jest.mock('../../../data/health/healthKitNative', () => ({
  createNativeHealthKitPort: () => {
    throw new Error('no native HealthKit under Jest');
  },
}));
jest.mock('../../../data/health/healthKitService', () => ({
  HealthAuthorizationStatus: { sharingAuthorized: 'sharingAuthorized' },
}));
jest.mock('../../../data/environment', () => ({
  getDataEnvironment: async () => ({
    db: { all: async () => [] },
    targets: {
      activeTarget: async () => mockStoredTarget,
      saveTarget: async (saved: RouteTarget) => {
        mockStoredTarget = saved;
        mockSavedTargets.push(saved);
      },
    },
  }),
}));
jest.mock('../../../data/repos/seedDataManager', () => ({ DEMO_USER_ID: 'demo-user' }));
jest.mock('../../../data/sync/runtime', () => ({
  notifyLocalMutation: () => {
    for (const listener of [...mockRuntimeListeners]) listener();
  },
  makeRuntimeSubscribe:
    () =>
    (listener: () => void): (() => void) => {
      mockRuntimeListeners.add(listener);
      return () => {
        mockRuntimeListeners.delete(listener);
      };
    },
}));
jest.mock('../TargetEditSheet', () => ({
  // The sheet's stand-in: the plan-reveal edit idiom, −50 kcal steps — one step, then Save goal
  // through the real edit model, exactly what the sheet's save button drives.
  TargetEditSheet: (props: { model: SheetModel }) => {
    const { Pressable, Text } = jest.requireActual('react-native');
    return (
      <Pressable
        testID="profile.sheetSave"
        onPress={() => {
          props.model.adjustKcal(-50);
          void props.model.save();
        }}
      >
        <Text>save goal</Text>
      </Pressable>
    );
  },
}));
jest.mock('../ProfileView', () => {
  const { Pressable, Text, View } = jest.requireActual('react-native');
  return {
    // Renders only what the route hands over: the assertion surface of the seams under test.
    ProfileView: (props: { stats: RouteStats; onEditTargets: (() => void) | null }) => (
      <View>
        <Text testID="profile.routeKcal">
          {props.stats.target === null ? 'none' : String(props.stats.target.dailyKcal)}
        </Text>
        <Text testID="profile.routeGoalKg">
          {props.stats.target === null ? 'none' : String(props.stats.target.goalWeightKg)}
        </Text>
        <Text testID="profile.routeEditState">
          {props.onEditTargets === null ? 'disabled' : 'enabled'}
        </Text>
        <Pressable testID="profile.routeEditTargets" onPress={props.onEditTargets ?? undefined}>
          <Text>goal weight</Text>
        </Pressable>
      </View>
    ),
  };
});

// eslint-disable-next-line import/first -- the route is imported after the mocks it reads
import ProfileRoute from '../../../app/(tabs)/profile';

const FIRST: RouteTarget = { dailyKcal: 2150, goalWeightKg: 74 };
const SECOND: RouteTarget = { dailyKcal: 1800, goalWeightKg: 74 };

/** One refresh of the mounted model, driven by the sync runtime's signal. */
async function signalRefresh(): Promise<void> {
  await act(async () => {
    fireRuntimeSignal();
    await flush();
  });
}

describe('ProfileRoute stats refresh', () => {
  beforeEach(() => {
    mockStoredTarget = null;
    mockSavedTargets.length = 0;
    mockRuntimeListeners.clear();
    mockFocusEffect = null;
  });

  it('holds the empty snapshot on the first render, shows the loaded figures once a refresh resolves, and enables editing the target', async () => {
    await render(<ProfileRoute />);
    expect(screen.getByTestId('profile.routeKcal').props.children).toBe('none');
    expect(screen.getByTestId('profile.routeEditState').props.children).toBe('disabled');

    mockStoredTarget = FIRST;
    await signalRefresh();

    expect(screen.getByTestId('profile.routeKcal').props.children).toBe('2150');
    expect(screen.getByTestId('profile.routeGoalKg').props.children).toBe('74');
    expect(screen.getByTestId('profile.routeEditState').props.children).toBe('enabled');
  });

  it('shows the replacement figures after a second refresh', async () => {
    mockStoredTarget = FIRST;
    await render(<ProfileRoute />);
    await signalRefresh();
    expect(screen.getByTestId('profile.routeKcal').props.children).toBe('2150');

    mockStoredTarget = SECOND;
    await signalRefresh();

    expect(screen.getByTestId('profile.routeKcal').props.children).toBe('1800');
    expect(screen.getByTestId('profile.routeGoalKg').props.children).toBe('74');
  });

  it('reads the saved goal in the Daily target row after Save goal in the sheet, without a relaunch', async () => {
    mockStoredTarget = FIRST;
    await render(<ProfileRoute />);
    await signalRefresh();
    expect(screen.getByTestId('profile.routeKcal').props.children).toBe('2150');

    await fireEvent.press(screen.getByTestId('profile.routeEditTargets'));
    await act(async () => {
      await fireEvent.press(screen.getByTestId('profile.sheetSave'));
      await flush();
    });

    expect(mockSavedTargets).toHaveLength(1);
    expect(screen.getByTestId('profile.routeKcal').props.children).toBe('2100');
    expect(screen.getByTestId('profile.routeEditState').props.children).toBe('enabled');
  });

  it('shows a target written while another tab was frontmost once the route refocuses', async () => {
    await render(<ProfileRoute />);
    expect(screen.getByTestId('profile.routeKcal').props.children).toBe('none');

    mockStoredTarget = FIRST;
    expect(mockFocusEffect).not.toBeNull();
    await act(async () => {
      mockFocusEffect?.();
      await flush();
    });

    expect(screen.getByTestId('profile.routeKcal').props.children).toBe('2150');
    expect(screen.getByTestId('profile.routeGoalKg').props.children).toBe('74');
  });

  it('presents the edit sheet inside a Modal above the tab screen (U-102)', async () => {
    mockStoredTarget = FIRST;
    await render(<ProfileRoute />);
    await signalRefresh();

    await fireEvent.press(screen.getByTestId('profile.routeEditTargets'));

    // The route presents the sheet in a Modal (the WeightTrendView way), and the
    // sheet's stand-in lives inside the Modal's host subtree, on the screen —
    // never an in-tree overlay.
    const modal = screen.getByTestId('profile.targetEditModal');
    expect(within(modal).getByTestId('profile.sheetSave')).toBeOnTheScreen();
  });

  it('leaves no listener on the sync runtime when the route unmounts', async () => {
    const view = await render(<ProfileRoute />);
    expect(mockRuntimeListeners.size).toBe(1);

    await view.unmount();

    expect(mockRuntimeListeners.size).toBe(0);
  });
});
