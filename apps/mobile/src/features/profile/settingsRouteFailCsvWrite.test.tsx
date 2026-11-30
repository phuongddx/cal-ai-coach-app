/**
 * U-100 (PL-14, round-3 frames 41 and 42): `--ccFailCsvWrite` reaches the write-failed row through the real
 * Settings route. The route is rendered over its real binding (`exportCsvAndShare`, `prepareCsvExport`); only
 * the data layer, the session, `Share` and the native file are doubles. With the flag the tap's write fails
 * and the row shows the typed error's reason, the EXP-WRITE code and Try again; without it the same tap
 * writes the file and opens the share sheet. The export prepared on open is never failed by the flag, or the
 * row would stay disabled.
 */
jest.mock('react', () => {
  const rnPath: string = (require as unknown as { resolve: (id: string) => string }).resolve('react-native');
  const root = rnPath.slice(0, rnPath.indexOf('/react-native/'));
  return jest.requireActual(`${root}/react`);
});
jest.mock('react/jsx-runtime', () => {
  const rnPath: string = (require as unknown as { resolve: (id: string) => string }).resolve('react-native');
  const root = rnPath.slice(0, rnPath.indexOf('/react-native/'));
  return jest.requireActual(`${root}/react/jsx-runtime`);
});

const mockFileCalls: { creates: number; writes: string[] } = { creates: 0, writes: [] };
jest.mock('expo-file-system', () => ({
  File: class {
    uri = 'file:///cache/CoachCal Data.csv';
    create() {
      mockFileCalls.creates += 1;
    }
    write(contents: string) {
      mockFileCalls.writes.push(contents);
    }
  },
  Paths: { cache: {} },
}));
jest.mock('expo-sharing');
jest.mock('../../data/environment', () => ({ getDataEnvironment: async () => ({ db: {} }) }));
jest.mock('../../data/repos/csvExport', () => ({
  createCsvExportService: () => ({
    buildFullExportCSV: async () => new TextEncoder().encode('# diary_entries\nid\nrow-1\n'),
  }),
}));
jest.mock('../../data/auth', () => ({
  getSessionStore: () => ({ getSession: () => null }),
  getAuthServices: () => ({ signOut: async () => undefined }),
}));
jest.mock('../../data/api', () => ({ deleteAccount: async () => undefined, resolveBaseUrl: () => 'http://localhost' }));
jest.mock('../../data/repos/engagementRepository', () => ({
  readAppSetting: async () => null,
  writeAppSetting: async () => undefined,
}));

import { render, screen, userEvent, waitFor } from '@testing-library/react-native';
import { Share } from 'react-native';

import SettingsRoute from '../../app/settings';
import { DEFAULT_DEBUG_FLAGS, type DebugFlags } from '../../debug/launchArgs';
import { AppEnvironmentProvider, type AppEnvironment } from '../../platform/appEnvironment';
import { settingsCopy } from './settingsCopy';

function environmentWith(flags: Partial<DebugFlags>): AppEnvironment {
  const merged: DebugFlags = { ...DEFAULT_DEBUG_FLAGS, ...flags };
  return {
    flags: () => merged,
    resetLocalData: async () => undefined,
  } as unknown as AppEnvironment;
}

let shareSpy: jest.SpyInstance;

beforeEach(() => {
  mockFileCalls.creates = 0;
  mockFileCalls.writes = [];
  shareSpy = jest.spyOn(Share, 'share').mockResolvedValue({ action: 'sharedAction', activityType: undefined });
});
afterEach(() => {
  shareSpy.mockRestore();
});

describe('Settings route with --ccFailCsvWrite', () => {
  it('the flag makes the tap fail to write and the screen shows the write-failed row with Try again', async () => {
    await render(
      <AppEnvironmentProvider value={environmentWith({ failCsvWrite: true })}>
        <SettingsRoute />
      </AppEnvironmentProvider>,
    );
    // The export prepared on open is not failed by the flag: the row becomes tappable.
    await waitFor(() => expect(mockFileCalls.writes).toHaveLength(1));
    mockFileCalls.writes = [];

    await userEvent.press(screen.getByTestId('settings.row.export'));

    await waitFor(() => expect(screen.getByTestId('settings.exportError')).toBeOnTheScreen());
    expect(screen.getByText("Couldn't create the file.")).toBeOnTheScreen();
    expect(screen.getByText('The file could not be written.')).toBeOnTheScreen();
    expect(screen.getByText(settingsCopy.exportFailedCode)).toBeOnTheScreen();
    expect(screen.getByTestId('settings.exportRetry')).toBeOnTheScreen();
    expect(mockFileCalls.writes).toEqual([]);
    expect(shareSpy).not.toHaveBeenCalled();
  });

  it('without the flag the same tap writes the file and opens the share sheet', async () => {
    await render(
      <AppEnvironmentProvider value={environmentWith({})}>
        <SettingsRoute />
      </AppEnvironmentProvider>,
    );
    await waitFor(() => expect(mockFileCalls.writes).toHaveLength(1));
    mockFileCalls.writes = [];

    await userEvent.press(screen.getByTestId('settings.row.export'));

    await waitFor(() => expect(shareSpy).toHaveBeenCalledTimes(1));
    expect(mockFileCalls.writes).toHaveLength(1);
    expect(screen.queryByTestId('settings.exportError')).toBeNull();
  });
});
