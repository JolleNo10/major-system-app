import { defineConfig } from 'vitest/config'
import path from 'node:path'

// Standalone config so tests don't load vite.config.ts (which pulls in the
// ESM-only Tailwind plugin). Focused logic and jsdom UI tests run without Vite.
export default defineConfig({
  resolve: {
    alias: { '@': path.resolve(__dirname, 'src') },
  },
  test: {
    include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
    environment: 'node',
    setupFiles: ['./src/testSetup.ts'],
  },
})
