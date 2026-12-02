/** @type {import('jest').Config} */
module.exports = {
  preset: 'jest-expo',
  testMatch: [
    '<rootDir>/src/**/*.test.[jt]s?(x)',
    '<rootDir>/config/**/*.test.[jt]s',
  ],
  testPathIgnorePatterns: ['/node_modules/', '/dist/', '/ios/'],
};
