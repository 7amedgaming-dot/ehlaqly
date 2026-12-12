// ESLint (flat config): Next.js core web vitals + TypeScript rules. `npm run lint`; CI runs it on every PR.
import next from 'eslint-config-next/core-web-vitals';
import ts from 'eslint-config-next/typescript';

const config = [
  ...next,
  ...ts,
  { ignores: ['.next/**', 'node_modules/**', 'public/**', 'android-app/**', 'ios-app/**', 'video/**', 'next-env.d.ts'] },
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
  {
    // The React Compiler rules (react-hooks v7) are newer than most of this code: shown as warnings while the
    // screens are split (refactor PR 10), not errors. rules-of-hooks and the rest stay errors.
    files: ['**/*.{js,jsx,mjs,ts,tsx}'],
    rules: {
      'react-hooks/set-state-in-effect': 'warn',
      'react-hooks/refs': 'warn',
      'react-hooks/purity': 'warn',
      'react-hooks/immutability': 'warn',
      'react-hooks/static-components': 'warn',
      'react-hooks/preserve-manual-memoization': 'warn',
    },
  },
  // Node scripts are CommonJS on purpose
  { files: ['**/*.cjs'], rules: { '@typescript-eslint/no-require-imports': 'off' } },
];
export default config;
