import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import { main, readNotes, validateRelease, parseArgs } from '../scripts/publish-release.mjs';

const cert = 'c'.repeat(64);
function workspace(versionCode = 3, versionName = '1.0.2', certificate = cert) {
  const dir = mkdtempSync(join(tmpdir(), 'samimine-release-'));
  const apk = Buffer.from(`fake apk ${versionCode}`);
  writeFileSync(join(dir, 'build.apk'), apk);
  const prepared = { packageName: 'dev.studios.samimine', versionCode, versionName, certificateSha256: certificate,
    sha256: createHash('sha256').update(apk).digest('hex'), apk: 'build.apk' };
  writeFileSync(join(dir, 'prepared.json'), JSON.stringify(prepared));
  writeFileSync(join(dir, 'notes.txt'), '- Nueva prueba de vigilancia\n\n- Corrección de sincronización\n');
  return dir;
}
const run = (dir, releases, extra = []) => main(['--prepared', join(dir, 'prepared.json'), '--notes-file', join(dir, 'notes.txt'), '--releases-dir', releases, ...extra],
  { now: () => new Date('2026-12-03T12:00:00Z') });

test('publishes stable.json, the APK and history', () => {
  const dir = workspace(); const releases = join(dir, 'releases');
  const stable = run(dir, releases);
  assert.equal(stable.apk, '/releases/samimine-1.0.2-3.apk');
  assert.deepEqual(stable.notes, ['Nueva prueba de vigilancia', 'Corrección de sincronización']);
  assert.ok(existsSync(join(releases, 'samimine-1.0.2-3.apk')));
  assert.deepEqual(JSON.parse(readFileSync(join(releases, 'stable.json'), 'utf8')), stable);
  assert.equal(JSON.parse(readFileSync(join(releases, 'history.json'), 'utf8')).length, 1);
  assert.equal(stable.minSupportedVersionCode, 1);
});

test('refuses downgrades, re-publishing and signer changes', () => {
  const releases = join(workspace(), 'releases');
  run(workspace(5, '1.1.0'), releases);
  assert.throws(() => run(workspace(5, '1.1.0'), releases), /debe superar/);
  assert.throws(() => run(workspace(4, '1.0.9'), releases), /debe superar/);
  assert.throws(() => run(workspace(6, '1.2.0', 'd'.repeat(64)), releases), /firma/);
  const next = run(workspace(6, '1.2.0'), releases, ['--min-supported', '6']);
  assert.equal(next.minSupportedVersionCode, 6);
  assert.throws(() => run(workspace(7, '1.3.0'), releases, ['--min-supported', '2']), /no puede ser menor/);
});

test('detects an APK modified after prepare', () => {
  const dir = workspace(); writeFileSync(join(dir, 'build.apk'), 'tampered');
  assert.throws(() => run(dir, join(dir, 'releases')), /cambió/);
});

test('validates notes and arguments', () => {
  assert.throws(() => readNotes('\n  \n'), /vacías/);
  assert.throws(() => readNotes('<script>alert(1)</script>'), /no válidas/);
  assert.throws(() => parseArgs(['--prepared', 'x']), /notes-file/);
  assert.throws(() => parseArgs(['--notes-file']), /Uso/);
  assert.throws(() => validateRelease({ packageName: 'com.other' }, null), /no es SamiMine/);
});
