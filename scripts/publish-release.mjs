// Publishes a prepared, signed SamiMine APK as the stable release of the download site.
// Input: the manifest written by `npm run distribution:prepare` in ../app (it already verified
// signer, package, version and that the APK is not debuggable). Output: public/releases/.
// Deploying the site to Netlify (git push or `npm run deploy`) makes it visible to the web and to the in-app updater.
import { readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, statSync } from 'node:fs';
import { resolve, join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

const PACKAGE = 'dev.studios.samimine';
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const releases = join(root, 'public', 'releases');
const json = path => JSON.parse(readFileSync(path, 'utf8').replace(/^﻿/, ''));
const sha256 = path => createHash('sha256').update(readFileSync(path)).digest('hex');

export function parseArgs(args) {
  const known = ['--prepared', '--notes-file', '--min-supported', '--releases-dir'];
  const options = {};
  for (let i = 0; i < args.length; i += 2) {
    if (!known.includes(args[i]) || !args[i + 1] || args[i + 1].startsWith('--') || options[args[i]] !== undefined) {
      throw Error('Uso: publish-release --notes-file notas.txt [--prepared ruta/prepared.json] [--min-supported N]');
    }
    options[args[i]] = args[i + 1];
  }
  if (!options['--notes-file']) throw Error('Indica --notes-file con las novedades (una por línea).');
  return options;
}

export function readNotes(text) {
  const notes = text.split(/\r?\n/).map(l => l.replace(/^[-*•]\s*/, '').trim()).filter(Boolean);
  if (!notes.length) throw Error('Las notas de la versión están vacías.');
  if (notes.length > 20 || notes.some(n => n.length > 300 || /[<>\u0000-\u001F]/.test(n))) {
    throw Error('Notas no válidas: hasta 20 líneas de 300 caracteres, sin etiquetas HTML.');
  }
  return notes;
}

/** Rules that keep every installed copy updatable: higher versionCode, same signing certificate. */
export function validateRelease(prepared, current, minSupported) {
  if (prepared.packageName !== PACKAGE) throw Error('El APK preparado no es SamiMine.');
  if (!Number.isSafeInteger(prepared.versionCode) || prepared.versionCode < 1) throw Error('versionCode no válido.');
  if (!/^[A-Za-z0-9][A-Za-z0-9._+-]{0,39}$/.test(prepared.versionName ?? '')) throw Error('versionName no válido.');
  if (!/^[0-9a-f]{64}$/.test(prepared.sha256 ?? '') || !/^[0-9a-f]{64}$/.test(prepared.certificateSha256 ?? '')) throw Error('Huellas no válidas.');
  if (current) {
    if (prepared.versionCode <= current.versionCode) throw Error(`versionCode ${prepared.versionCode} debe superar a la versión publicada (${current.versionCode}).`);
    if (prepared.certificateSha256 !== current.certificateSha256) throw Error('La firma difiere de la versión publicada: las instalaciones existentes no podrían actualizarse.');
  }
  const minimum = minSupported === undefined ? (current?.minSupportedVersionCode ?? 1) : Number(minSupported);
  if (!Number.isSafeInteger(minimum) || minimum < 1 || minimum > prepared.versionCode) throw Error('--min-supported debe estar entre 1 y el nuevo versionCode.');
  if (current && minimum < (current.minSupportedVersionCode ?? 1)) throw Error('--min-supported no puede ser menor que el de la versión publicada.');
  return minimum;
}

export function main(args = process.argv.slice(2), { now = () => new Date(), releasesDir = releases } = {}) {
  const options = parseArgs(args);
  const preparedPath = resolve(options['--prepared'] ?? join(root, '..', 'app', '.local', 'distribution', 'prepared.json'));
  if (!existsSync(preparedPath)) throw Error(`No existe ${preparedPath}. Ejecuta primero "npm run distribution:prepare" en la carpeta app.`);
  const prepared = json(preparedPath);
  const apkSource = resolve(dirname(preparedPath), prepared.apk ?? '');
  if (dirname(apkSource) !== dirname(preparedPath) || !apkSource.endsWith('.apk') || !existsSync(apkSource)) throw Error('Ruta de APK no válida en la preparación.');
  if (sha256(apkSource) !== prepared.sha256) throw Error('El APK cambió después de prepararlo. Vuelve a ejecutar prepare.');
  const notes = readNotes(readFileSync(resolve(options['--notes-file']), 'utf8'));

  releasesDir = resolve(options['--releases-dir'] ?? releasesDir);
  mkdirSync(releasesDir, { recursive: true });
  const stablePath = join(releasesDir, 'stable.json');
  const current = existsSync(stablePath) ? json(stablePath) : null;
  const minSupported = validateRelease(prepared, current, options['--min-supported']);

  const fileName = `samimine-${prepared.versionName}-${prepared.versionCode}.apk`;
  copyFileSync(apkSource, join(releasesDir, fileName));
  if (sha256(join(releasesDir, fileName)) !== prepared.sha256) throw Error('La copia del APK no coincide.');

  const stable = {
    channel: 'stable',
    packageName: PACKAGE,
    versionCode: prepared.versionCode,
    versionName: prepared.versionName,
    minSupportedVersionCode: minSupported,
    apk: `/releases/${fileName}`,
    size: statSync(join(releasesDir, fileName)).size,
    sha256: prepared.sha256,
    certificateSha256: prepared.certificateSha256,
    publishedAt: now().toISOString(),
    notes,
  };
  const historyPath = join(releasesDir, 'history.json');
  const history = existsSync(historyPath) ? json(historyPath) : [];
  writeFileSync(historyPath, JSON.stringify([...history, stable], null, 2) + '\n');
  writeFileSync(stablePath, JSON.stringify(stable, null, 2) + '\n');
  console.log(`Versión ${stable.versionName} (${stable.versionCode}) lista en ${releasesDir}.`);
  console.log('Publica el sitio en Netlify (git push al repositorio conectado, o "npm run deploy") para que la web y la app la detecten.');
  return stable;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { main(); } catch (error) { console.error(`Publicación: ${error.message}`); process.exitCode = 1; }
}

