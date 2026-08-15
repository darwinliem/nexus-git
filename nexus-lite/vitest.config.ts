import {defineConfig} from 'vitest/config';

// Only the platform-free logic is unit tested here: `src/core` and the
// services that take their engines by injection import no React Native code,
// so they run unmodified under node.
export default defineConfig({
  test: {
    include: ['src/core/**/*.test.ts', 'src/services/**/*.test.ts'],
    environment: 'node',
    watch: false,
    testTimeout: 10000,
  },
});
