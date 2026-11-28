// Tests for the icon-assets mode of check-artifact-compliance.mjs (U-80): the store icon — the
// top-level `icon` of app.config.ts — is a 1024 by 1024 PNG without an alpha channel (the color
// type byte of the IHDR), and the `.icon` bundle of `ios.icon` carries its icon.json.
//
//   node --test scripts/rn/check-artifact-compliance.test.mjs
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = new URL('./check-artifact-compliance.mjs', import.meta.url).pathname;

const CONFIG = `export default {
  icon: './assets/store-icon.png',
  ios: {
    icon: './assets/icon/AppIcon.icon',
  },
};
`;

/**
 * A minimal PNG: the 8-byte signature, an IHDR chunk (length, type, 13 data bytes, zero CRC — the
 * check reads the header, it does not verify the CRC) and IEND. Enough for a header reader.
 */
function png(width, height, colorType) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write('IHDR', 4, 'ascii');
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  ihdr[16] = 8; // bit depth
  ihdr[17] = colorType;
  const iend = Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44]);
  return Buffer.concat([signature, ihdr, iend]);
}

function fixture({ width = 1024, height = 1024, colorType = 2, bundleIconJson = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cc-icon-assets-'));
  writeFileSync(join(dir, 'app.config.ts'), CONFIG);
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(join(dir, 'assets', 'store-icon.png'), png(width, height, colorType));
  mkdirSync(join(dir, 'assets', 'icon', 'AppIcon.icon'), { recursive: true });
  if (bundleIconJson) writeFileSync(join(dir, 'assets', 'icon', 'AppIcon.icon', 'icon.json'), '{}');
  return dir;
}

function runAssetsMode(dir) {
  return spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8' });
}

describe('check-artifact-compliance.mjs icon-assets mode (U-80)', () => {
  test('passes when the store icon is an opaque 1024 PNG and the bundle has its icon.json', () => {
    const run = runAssetsMode(fixture());
    assert.equal(run.status, 0);
    assert.match(run.stdout, /PASS  the store icon is 1024 by 1024/);
    assert.match(run.stdout, /PASS  the store icon has no alpha channel/);
    assert.match(run.stdout, /PASS  the \.icon bundle has its icon\.json/);
    assert.match(run.stdout, /ICON-ASSETS-OK/);
  });

  test('fails when the store icon carries an alpha channel (color type 6)', () => {
    const run = runAssetsMode(fixture({ colorType: 6 }));
    assert.equal(run.status, 1);
    assert.match(run.stdout, /FAIL  the store icon has no alpha channel/);
    assert.match(run.stdout, /ICON-ASSETS-FAILED/);
  });

  test('fails when the store icon is not 1024 by 1024', () => {
    const run = runAssetsMode(fixture({ width: 512, height: 512 }));
    assert.equal(run.status, 1);
    assert.match(run.stdout, /FAIL  the store icon is 1024 by 1024/);
    assert.match(run.stdout, /ICON-ASSETS-FAILED/);
  });

  test('fails when the .icon bundle misses its icon.json', () => {
    const run = runAssetsMode(fixture({ bundleIconJson: false }));
    assert.equal(run.status, 1);
    assert.match(run.stdout, /FAIL  the \.icon bundle has its icon\.json/);
    assert.match(run.stdout, /ICON-ASSETS-FAILED/);
  });
});
