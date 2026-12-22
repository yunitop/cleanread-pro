#!/usr/bin/env node
/**
 * Build the Chrome Web Store submission ZIP.
 * Usage: node scripts/build-zip.mjs [--out ../../downloads/cleanread-pro-v<version>.zip]
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'manifest.json'), 'utf8'));
const version = manifest.version;

const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const defaultOut = path.resolve(ROOT, '..', 'downloads', `cleanread-pro-v${version}.zip`);
const outPath = outIdx !== -1 && args[outIdx + 1] ? path.resolve(process.cwd(), args[outIdx + 1]) : defaultOut;

const INCLUDE = [
  'manifest.json',
  '_locales',
  'icons/icon16.png',
  'icons/icon32.png',
  'icons/icon48.png',
  'icons/icon128.png',
  'config.js',
  'src/lib',
  'background',
  'content',
  'popup',
  'privacy.html',
  'LICENSE'
];

const py = `
import os, sys, zipfile
root, out_path = sys.argv[1], sys.argv[2]
includes = sys.argv[3:]
files = []
for inc in includes:
    p = os.path.join(root, inc)
    if os.path.isdir(p):
        for dp, dn, fn in os.walk(p):
            dn.sort(); fn.sort()
            for f in fn:
                if f.startswith('.') or f.endswith('.map'):
                    continue
                files.append(os.path.relpath(os.path.join(dp, f), root))
    elif os.path.isfile(p):
        files.append(inc)
    else:
        raise SystemExit('missing include: ' + inc)
files = sorted(set(files))
os.makedirs(os.path.dirname(out_path), exist_ok=True)
with zipfile.ZipFile(out_path, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for rel in files:
        z.write(os.path.join(root, rel), rel)
print('zipped', len(files), 'files ->', out_path, os.path.getsize(out_path), 'bytes')
for rel in files:
    print('  ', rel)
`;

const res = spawnSync('python3', ['-c', py, ROOT, outPath, ...INCLUDE], { encoding: 'utf8' });
if (res.status !== 0) {
  console.error(res.stderr || res.stdout);
  process.exit(res.status || 1);
}
process.stdout.write(res.stdout);
