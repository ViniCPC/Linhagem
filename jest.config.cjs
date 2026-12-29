module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/dist/api'],
  testMatch: ['<rootDir>/dist/api/test/caderno/*.spec.js'],
  setupFiles: ['<rootDir>/dist/api/test/caderno/ambiente.js'],
  transform: {},
  testTimeout: 30000,
  restoreMocks: true,
  coverageProvider: 'v8',
  collectCoverageFrom: ['dist/api/src/modulos/**/*.js'],
  coverageReporters: ['text', 'html', 'json-summary'],
  verbose: true,
};
