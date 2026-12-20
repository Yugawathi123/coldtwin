import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  plugins: [react()],
  // keep other checkouts under .claude/ out of the test run
  test: { testTimeout: 30000, include: ['tests/**/*.test.ts'] },
})
