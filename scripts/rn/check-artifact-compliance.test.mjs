// Tests for the icon-assets mode of check-artifact-compliance.mjs (U-80): the store icon — the
// top-level `icon` of app.config.ts — is a 1024 by 1024 PNG without an alpha channel (the color
// type byte of the IHDR, and a `tRNS` chunk fails too), and the `.icon` bundle of `ios.icon`
// carries its icon.json.
//
//   node --test scripts/rn/check-artifact-compliance.test.mjs
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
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
 * check reads the header, it does not verify the CRC), an optional `tRNS` chunk and IEND.
 */
function png(width, height, colorType, { trns = false } = {}) {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(25);
  ihdr.writeUInt32BE(13, 0);
  ihdr.write('IHDR', 4, 'ascii');
  ihdr.writeUInt32BE(width, 8);
  ihdr.writeUInt32BE(height, 12);
  ihdr[16] = 8; // bit depth
  ihdr[17] = colorType;
  const chunks = [signature, ihdr];
  if (trns) {
    // A truecolor tRNS: 2 bytes per channel, all zero. The walker only reads the type.
    const chunk = Buffer.alloc(14);
    chunk.writeUInt32BE(6, 0);
    chunk.write('tRNS', 4, 'ascii');
    chunks.push(chunk);
  }
  const iend = Buffer.from([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44]);
  chunks.push(iend);
  return Buffer.concat(chunks);
}

function fixture({ width = 1024, height = 1024, colorType = 2, trns = false, bundleIconJson = true } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'cc-icon-assets-'));
  writeFileSync(join(dir, 'app.config.ts'), CONFIG);
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(join(dir, 'assets', 'store-icon.png'), png(width, height, colorType, { trns }));
  mkdirSync(join(dir, 'assets', 'icon', 'AppIcon.icon'), { recursive: true });
  if (bundleIconJson) writeFileSync(join(dir, 'assets', 'icon', 'AppIcon.icon', 'icon.json'), '{}');
  return dir;
}

function runAssetsMode(dir) {
  return spawnSync(process.execPath, [SCRIPT, dir], { encoding: 'utf8' });
}

describe('check-artifact-compliance.mjs icon-assets mode (U-80)', () => {
  test('passes when the store icon is an opaque 1024 PNG and the bundle has its icon.json', (t) => {
    const dir = fixture();
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const run = runAssetsMode(dir);
    assert.equal(run.status, 0);
    assert.match(run.stdout, /PASS  the store icon is 1024 by 1024/);
    assert.match(run.stdout, /PASS  the store icon has no alpha channel/);
    assert.match(run.stdout, /PASS  the \.icon bundle has its icon\.json/);
    assert.match(run.stdout, /ICON-ASSETS-OK/);
  });

  test('fails when the store icon carries an alpha channel (color type 6)', (t) => {
    const dir = fixture({ colorType: 6 });
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const run = runAssetsMode(dir);
    assert.equal(run.status, 1);
    assert.match(run.stdout, /FAIL  the store icon has no alpha channel/);
    assert.match(run.stdout, /ICON-ASSETS-FAILED/);
  });

  test('fails when a color type without an alpha channel carries a tRNS chunk', (t) => {
    const dir = fixture({ colorType: 2, trns: true });
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const run = runAssetsMode(dir);
    assert.equal(run.status, 1);
    assert.match(run.stdout, /FAIL  the store icon has no alpha channel  \(color type 2, tRNS chunk present\)/);
    assert.match(run.stdout, /ICON-ASSETS-FAILED/);
  });

  test('fails when the store icon is not 1024 by 1024', (t) => {
    const dir = fixture({ width: 512, height: 512 });
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const run = runAssetsMode(dir);
    assert.equal(run.status, 1);
    assert.match(run.stdout, /FAIL  the store icon is 1024 by 1024/);
    assert.match(run.stdout, /ICON-ASSETS-FAILED/);
  });

  test('fails when the .icon bundle misses its icon.json', (t) => {
    const dir = fixture({ bundleIconJson: false });
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const run = runAssetsMode(dir);
    assert.equal(run.status, 1);
    assert.match(run.stdout, /FAIL  the \.icon bundle has its icon\.json/);
    assert.match(run.stdout, /ICON-ASSETS-FAILED/);
  });

  test('accepts a target with a trailing slash (apps/mobile/ still enters the assets mode)', (t) => {
    const dir = fixture();
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const run = runAssetsMode(`${dir}/`);
    assert.equal(run.status, 0);
    assert.match(run.stdout, /ICON-ASSETS-OK/);
  });
});
