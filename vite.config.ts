/// <reference types="vitest/config" />
import { defineConfig } from 'vite';
import { pwa } from './pwa/vitePlugin.ts';

export default defineConfig({
  base: './',
  plugins: [pwa()],
  build: { target: 'es2022', assetsInlineLimit: 0 },
  // agent worktrees live under .claude/worktrees: keep their copies out of this checkout's tests and dev server
  test: { include: ['tests/**/*.test.ts'] },
  server: { watch: { ignored: ['**/.claude/**'] } },
});
