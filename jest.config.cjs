module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/dist/api'],
  testMatch: ['unit', 'integration', 'e2e'].map((p) => `<rootDir>/dist/api/test/${p}/*.spec.js`),
  setupFiles: ['<rootDir>/dist/api/test/helpers/ambiente.js'],
  transform: {},
  testTimeout: 30000,
  restoreMocks: true,
  coverageProvider: 'v8',
  collectCoverageFrom: ['dist/api/src/**/*.js'],
  // O relatório sai do c8, com as suítes do Node somadas. Veja scripts/cobertura-jest.cjs.
  coverageReporters: [],
  reporters: ['default', '<rootDir>/scripts/cobertura-jest.cjs'],
  verbose: true,
};
