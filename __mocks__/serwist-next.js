// Jest stub for @serwist/next (ESM-only, uses import.meta — cannot be
// loaded by Jest's CJS runtime). Suites that require next.config.js
// only assert headers/config shape, so an identity wrapper is exact:
// withSerwist(config) === config for assertion purposes. The real
// Serwist wrapping is exercised by `next build`, not Jest.
module.exports = {
  __esModule: true,
  default: () => (config) => config,
};
