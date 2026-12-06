import { resolve } from 'path'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
  },
  resolve: {
    alias: {
      '@root': resolve(import.meta.dirname, 'src'),
      '@components': resolve(import.meta.dirname, 'src/components'),
      '@utilities': resolve(import.meta.dirname, 'src/utilities'),
      '@hooks': resolve(import.meta.dirname, 'src/hooks'),
    },
  },
})
