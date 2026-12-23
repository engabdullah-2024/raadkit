import js from '@eslint/js';
import ts from 'typescript-eslint';

const node = { process: 'readonly', console: 'readonly', URL: 'readonly' };
export default ts.config(
  { ignores: ['**/dist/', '**/node_modules/', 'docs/'] },
  js.configs.recommended,
  ...ts.configs.strict,
  {
    languageOptions: { globals: node },
    rules: {
      '@typescript-eslint/no-non-null-assertion': 'off',
      '@typescript-eslint/no-unused-vars': ['error', { varsIgnorePattern: '^_', argsIgnorePattern: '^_' }],
      '@typescript-eslint/no-dynamic-delete': 'off',
    },
  },
  {
    // Boundary: only src/browser talks to Playwright.
    files: ['packages/raadkit/src/**/*.ts'],
    ignores: ['packages/raadkit/src/browser/**'],
    rules: { 'no-restricted-imports': ['error', { paths: ['playwright-core'] }] },
  },
);
