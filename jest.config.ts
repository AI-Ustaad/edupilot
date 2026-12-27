import type { Config } from '@jest/types';

const config: Config.InitialOptions = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/repositories', '<rootDir>/services', '<rootDir>/__tests__', '<rootDir>/app'],
  testMatch: ['**/*.test.ts', '**/*.spec.ts'],
  transform: {
    '^.+\\.tsx?$': [
      'ts-jest',
      {
        tsconfig: {
          jsx: 'react-jsx',
        },
      },
    ],
    // jose v6 is ESM-only (dist/webapi/*.js uses `import`); transform it to CJS
    // so suites importing lib/auth/edge-session.ts can execute real assertions.
    '^.+\\.jsx?$': [
      'ts-jest',
      {
        tsconfig: {
          jsx: 'react-jsx',
          allowJs: true,
        },
      },
    ],
  },
  // Do not ignore jose in node_modules for transformation (default ignores all).
  transformIgnorePatterns: ['/node_modules/(?!(jose)/)'],
  moduleNameMapper: {
    '^@/(.*)$': '<rootDir>/$1',
    // @serwist/next is ESM-only (import.meta) and next.config.js
    // requires it; stub it for suites that load next.config.js.
    '^@serwist/next$': '<rootDir>/__mocks__/serwist-next.js',
  },
  setupFiles: ['<rootDir>/test-setup.ts'],
  setupFilesAfterEnv: ['<rootDir>/__tests__/setup.ts'],
  testPathIgnorePatterns: ['/node_modules/', '/.next/', '/__tests__/setup\\.ts$', '/__tests__/utils/'],
};

export default config;
