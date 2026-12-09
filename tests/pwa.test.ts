import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { precacheable, serviceWorker } from '../pwa/vitePlugin';

describe('installable web app', () => {
  it('precaches every built file but the service worker itself', () => {
    expect(precacheable(['assets/a.webp', 'index.html', 'sw.js', 'manifest.webmanifest']))
      .toEqual(['assets/a.webp', 'index.html', 'manifest.webmanifest']);
  });

  it('versions the worker by its file list, so any changed file makes a new version', () => {
    const a = serviceWorker([{ url: 'index.html', rev: '111' }], '');
    const b = serviceWorker([{ url: 'index.html', rev: '222' }], '');
    const version = (s: string) => /const VERSION = "(\w+)"/.exec(s)![1];
    expect(version(a)).not.toBe(version(b));
    expect(version(a)).toBe(version(serviceWorker([{ url: 'index.html', rev: '111' }], '')));
    expect(a).toContain('const PRECACHE = [{"url":"index.html","rev":"111"}]');
  });

  it('has a manifest with the icons an install needs', () => {
    const m = JSON.parse(readFileSync('public/manifest.webmanifest', 'utf8')) as { icons: { sizes: string; purpose: string }[]; start_url: string; display: string };
    expect(m.start_url).toBe('./');
    expect(m.display).toBe('standalone');
    expect(m.icons.some(i => i.sizes === '192x192')).toBe(true);
    expect(m.icons.some(i => i.sizes === '512x512' && i.purpose === 'any')).toBe(true);
    expect(m.icons.some(i => i.purpose === 'maskable')).toBe(true);
  });
});
