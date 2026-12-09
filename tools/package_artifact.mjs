#!/usr/bin/env node
// Package the Vite build as the playable claude.ai artifact.
//
// The artifact is a copy of dist/ whose index.html holds only the contents of <head>
// followed by the contents of <body>: no doctype and no <html>, <head> or <body> tags,
// because the artifact host supplies its own document around the page.
//
//   npm run package:artifact                 # build, then write artifact/
//   node tools/package_artifact.mjs --no-build --out some/dir
//
// This only prepares the folder. Publishing it (to the same artifact URL, to keep the
// link) is a separate step.
import { execSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function parseArgs(argv) {
  const opts = { build: true, dist: join(ROOT, 'dist'), out: join(ROOT, 'artifact') };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--no-build') opts.build = false;
    else if (a === '--build') opts.build = true;
    else if (a === '--out' || a === '-o') opts.out = resolve(argv[++i] ?? '');
    else if (a === '--dist') opts.dist = resolve(argv[++i] ?? '');
    else if (a === '-h' || a === '--help') {
      console.log('Usage: node tools/package_artifact.mjs [--no-build] [--dist DIR] [--out DIR]\n' +
        '  --no-build  use the existing dist/ instead of running `npm run build` first\n' +
        '  --dist DIR  build output to package (default dist/)\n' +
        '  --out DIR   where to write the artifact folder (default artifact/)');
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  return opts;
}

/** True if path is dir itself or somewhere inside it. */
function within(dir, path) {
  const rel = relative(resolve(dir), resolve(path));
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

/** Inner HTML of the first <tag ...>...</tag> in html. */
function inner(html, tag) {
  const m = html.match(new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*)</${tag}>`, 'i'));
  if (!m) throw new Error(`index.html has no <${tag}> element`);
  return m[1];
}

/** Drop blank edge lines and the indentation every line shares. */
function dedent(text) {
  const lines = text.replace(/\r\n/g, '\n').split('\n');
  while (lines.length && !lines[0].trim()) lines.shift();
  while (lines.length && !lines[lines.length - 1].trim()) lines.pop();
  const indents = lines.filter((l) => l.trim()).map((l) => l.match(/^[ \t]*/)[0].length);
  const cut = indents.length ? Math.min(...indents) : 0;
  return lines.map((l) => l.slice(cut)).join('\n');
}

export function reduceIndexHtml(html) {
  return `${dedent(inner(html, 'head'))}\n${dedent(inner(html, 'body'))}\n`;
}

function main() {
  const opts = parseArgs(process.argv.slice(2));
  const out = resolve(opts.out);
  // the output folder is wiped first: never let that be the repo, a folder holding it,
  // the build being copied, or one of the source folders
  const protectedDirs = [opts.dist, ...['src', 'public', 'art', 'tools', 'docs', 'tests', 'node_modules', '.git']
    .map((d) => join(ROOT, d))];
  if (within(out, ROOT) || protectedDirs.some((d) => within(d, out) || within(out, d))) {
    console.error(`Refusing to write the artifact to ${out}`);
    process.exit(2);
  }

  if (opts.build) {
    console.log('Running npm run build ...');
    execSync('npm run build', { cwd: ROOT, stdio: 'inherit' });
  }
  const index = join(opts.dist, 'index.html');
  if (!existsSync(index)) {
    console.error(`No ${relative(ROOT, index) || index}: run \`npm run build\` first (or drop --no-build).`);
    process.exit(1);
  }

  rmSync(out, { recursive: true, force: true });
  cpSync(opts.dist, out, { recursive: true });
  // the installable app's service worker can't run inside the artifact's frame (src/pwa.ts skips it there)
  rmSync(join(out, 'sw.js'), { force: true });
  const reduced = reduceIndexHtml(readFileSync(index, 'utf8'));
  writeFileSync(join(out, 'index.html'), reduced);
  console.log(`Artifact folder ready: ${relative(process.cwd(), out) || out}`);
  console.log(`index.html reduced to head + body contents (${reduced.length} bytes). Nothing was published.`);
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
