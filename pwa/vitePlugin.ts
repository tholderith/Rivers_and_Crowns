// Vite plugin for the installable web app: after a production build, write dist/sw.js,
// the service worker (pwa/sw.js) with the list of every built file and its content hash.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import type { Plugin, ResolvedConfig } from 'vite';

export interface PrecacheEntry { url: string; rev: string }

const SW = 'sw.js';

/** Every file under dir, as forward-slash paths relative to it. */
export function listFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(relative(dir, p).split(sep).join('/'));
    }
  };
  walk(dir);
  return out.sort();
}

/** The files the service worker downloads: everything but itself. */
export function precacheable(files: string[]): string[] {
  return files.filter(f => f !== SW);
}

/** dist/sw.js: the version and precache list, then the worker's code. */
export function serviceWorker(entries: PrecacheEntry[], code: string): string {
  const version = createHash('sha256').update(entries.map(e => `${e.url} ${e.rev}`).join('\n')).digest('hex').slice(0, 12);
  return `const VERSION = ${JSON.stringify(version)};\nconst PRECACHE = ${JSON.stringify(entries)};\n\n${code}`;
}

export function pwa(): Plugin {
  let config: ResolvedConfig;
  return {
    name: 'rivers-and-crowns-pwa',
    apply: 'build',
    configResolved(c) { config = c; },
    closeBundle() {
      const out = resolve(config.root, config.build.outDir);
      const entries = precacheable(listFiles(out)).map(url => ({
        url,
        rev: createHash('sha256').update(readFileSync(join(out, url))).digest('hex').slice(0, 12),
      }));
      const code = readFileSync(resolve(config.root, 'pwa', SW), 'utf8');
      writeFileSync(join(out, SW), serviceWorker(entries, code));
      const mb = entries.reduce((n, e) => n + statSync(join(out, e.url)).size, 0) / 1e6;
      config.logger.info(`pwa: ${SW} precaches ${entries.length} files (${mb.toFixed(1)} MB)`);
    },
  };
}
