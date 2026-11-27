import js from '@eslint/js';
import globals from 'globals';

export default [
  // The templates are reference files for projects, not code of this repository; the sample
  // project is a checkout of another repository.
  { ignores: ['plugins/capline/templates/**', '.sample/**', 'node_modules/**'] },
  js.configs.recommended,
  { languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: globals.node } },
  {
    files: ['test/**/*.{js,mjs}'],
    languageOptions: { globals: { ...globals.node, ...globals.vitest } },
  },
];
