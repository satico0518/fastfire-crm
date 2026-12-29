/** Pruebas del servidor de cotizaciones: corren en Node, sin los mocks del navegador. */
module.exports = {
  roots: ['<rootDir>/netlify'],
  testEnvironment: 'node',
  testMatch: ['**/__tests__/**/*.test.ts'],
  transform: { '^.+\\.(js|ts|tsx)$': 'babel-jest' },
  moduleFileExtensions: ['ts', 'tsx', 'js', 'json'],
};
