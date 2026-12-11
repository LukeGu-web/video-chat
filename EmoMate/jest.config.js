/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  testMatch: [
    '<rootDir>/src/**/*.test.[jt]s?(x)',
    '<rootDir>/config/**/*.test.[jt]s',
  ],
  testPathIgnorePatterns: ['/node_modules/', '/dist/', '/ios/'],
  // With a cold transform cache the first test of a component file loads React Native
  // and takes 5-14 s; the 5 s default made those tests fail at random
  testTimeout: 20000,
};
