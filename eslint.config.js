import js from '@eslint/js';
import hooks from 'eslint-plugin-react-hooks';
import globals from 'globals';

// Flache Config: Oberfläche (web/src) mit Browser-Umgebung, Rest (Server, Hauptprozess, Tests) mit Node.
// Ohne eslint-plugin-react: Komponenten, die nur im JSX vorkommen, zählen über das Muster Großbuchstabe als benutzt.
const unused = ['warn', { args: 'none', varsIgnorePattern: '^[A-Z_]', caughtErrors: 'none' }];

export default [
  { ignores: ['web/dist/**', 'node_modules/**', 'android/**', 'dist/**', 'release/**', 'build/**', '.claude/**'] },
  js.configs.recommended,
  {
    files: ['**/*.{js,jsx,mjs,cjs}'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', parserOptions: { ecmaFeatures: { jsx: true } }, globals: { ...globals.node, __MX_VERSION__: 'readonly' } },
    rules: {
      'no-unused-vars': unused,
      'no-empty': ['warn', { allowEmptyCatch: true }],
      'preserve-caught-error': 'off',
      'no-irregular-whitespace': ['error', { skipStrings: true, skipRegExps: true, skipTemplates: true, skipComments: true }],
    },
  },
  {
    files: ['web/src/**/*.{js,jsx}'],
    plugins: { 'react-hooks': hooks },
    languageOptions: { globals: { ...globals.browser, __MX_VERSION__: 'readonly' } },
    rules: { 'react-hooks/rules-of-hooks': 'error', 'react-hooks/exhaustive-deps': 'warn' },
  },
  // Oberflächentests schicken Funktionen in den Browser (page.evaluate)
  { files: ['test/ui/**'], languageOptions: { globals: { ...globals.node, ...globals.browser } } },
  { files: ['**/*.cjs'], languageOptions: { sourceType: 'commonjs' } },
];
