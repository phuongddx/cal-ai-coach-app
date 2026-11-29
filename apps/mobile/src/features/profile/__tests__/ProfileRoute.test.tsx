/**
 * The Profile route's stats subscription (src/app/(tabs)/profile.tsx). The route must read the
 * figures through the snapshot seam — `useSyncExternalStore(model.subscribe, model.getSnapshot)`
 * (U-84). The defect of U-77f: the route read `model.stats` in render without subscribing, and
 * under the React Compiler (which Jest does not run, so only the compiler config can see it) that
 * read is memoized on the model, whose identity never changes — the EMPTY_STATS of the first
 * render froze on screen, every figure read an em dash and the "Goal weight" row stayed disabled.
 * The test lives here, not under src/app, where every file is a route. It mounts the route with a
 * double model whose `refresh` resolves figures from a queue the test controls: the mount refresh
 * hits an empty queue (the empty snapshot holds), then each test-driven refresh replaces the
 * snapshot and the route must put the new figures on the screen.
 */
import { act, render, screen } from '@testing-library/react-native';

type RouteStats = { target: { dailyKcal: number } | null; latestKg: number | null };
type FakeModel = { stats: RouteStats; refresh: () => Promise<void> };

const mockCreated: FakeModel[] = [];
let mockQueue: RouteStats[] = [];

jest.mock('expo-router', () => ({ useRouter: () => ({ push: jest.fn() }) }));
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
  getDataEnvironment: () =>
    Promise.resolve({ db: { all: async () => [] }, targets: { activeTarget: async () => null } }),
}));
jest.mock('../../../data/repos/seedDataManager', () => ({ DEMO_USER_ID: 'demo-user' }));
jest.mock('../../../data/sync/runtime', () => ({ notifyLocalMutation: jest.fn() }));
jest.mock('../targetEditModel', () => ({ createTargetEditModel: () => ({}) }));
jest.mock('../TargetEditSheet', () => ({ TargetEditSheet: () => null }));
jest.mock('../ProfileView', () => {
  const { View, Text } = jest.requireActual('react-native');
  return {
    // Renders only what the route hands over: the assertion surface of the seam under test.
    ProfileView: (props: { stats: RouteStats; onEditTargets: (() => void) | null }) => (
      <View>
        <Text testID="profile.routeKcal">
          {props.stats.target === null ? 'none' : String(props.stats.target.dailyKcal)}
        </Text>
        <Text testID="profile.routeLatestKg">
          {props.stats.latestKg === null ? 'none' : String(props.stats.latestKg)}
        </Text>
        <Text testID="profile.routeEditTargets">
          {props.onEditTargets === null ? 'disabled' : 'enabled'}
        </Text>
      </View>
    ),
  };
});
jest.mock('../profileModel', () => {
  const actual = jest.requireActual('../profileModel');
  return {
    ...actual,
    createProfileModel: () => {
      const listeners = new Set<() => void>();
      const model = {
        ownerId: 'demo-user',
        stats: actual.EMPTY_STATS,
        subscribe: (listener: () => void) => {
          listeners.add(listener);
          return () => {
            listeners.delete(listener);
          };
        },
        getRevision: () => 0,
        getSnapshot: () => model.stats,
        refresh: async () => {
          const next = mockQueue.shift();
          if (next === undefined) return;
          model.stats = next;
          for (const listener of [...listeners]) listener();
        },
      };
      mockCreated.push(model);
      return model;
    },
  };
});

// eslint-disable-next-line import/first -- the route is imported after the mocks it reads
import ProfileRoute from '../../../app/(tabs)/profile';

const FIRST: RouteStats = { target: { dailyKcal: 2150 }, latestKg: 82.4 };
const SECOND: RouteStats = { target: { dailyKcal: 1800 }, latestKg: 81.5 };

/** One refresh of the mounted double, wrapped so the subscription's setState stays in act. */
async function refreshMounted(): Promise<void> {
  await act(async () => {
    await mockCreated[0]?.refresh();
  });
}

describe('ProfileRoute stats subscription', () => {
  beforeEach(() => {
    mockCreated.length = 0;
    mockQueue = [];
  });

  it('holds the empty snapshot on the first render, shows the loaded figures once a refresh resolves, and enables editing the target', async () => {
    await render(<ProfileRoute />);
    expect(screen.getByTestId('profile.routeKcal').props.children).toBe('none');
    expect(screen.getByTestId('profile.routeEditTargets').props.children).toBe('disabled');

    mockQueue.push(FIRST);
    await refreshMounted();

    expect(screen.getByTestId('profile.routeKcal').props.children).toBe('2150');
    expect(screen.getByTestId('profile.routeLatestKg').props.children).toBe('82.4');
    expect(screen.getByTestId('profile.routeEditTargets').props.children).toBe('enabled');
  });

  it('shows the replacement figures after a second refresh', async () => {
    await render(<ProfileRoute />);
    mockQueue.push(FIRST);
    await refreshMounted();
    expect(screen.getByTestId('profile.routeKcal').props.children).toBe('2150');

    mockQueue.push(SECOND);
    await refreshMounted();

    expect(screen.getByTestId('profile.routeKcal').props.children).toBe('1800');
    expect(screen.getByTestId('profile.routeLatestKg').props.children).toBe('81.5');
  });
});
