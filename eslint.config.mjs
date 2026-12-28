import tseslint from 'typescript-eslint';
export default tseslint.config(
  { ignores: ['**/drizzle/**', 'dist/**', 'node_modules/**', '.angular/**', '.local/**'] },
  ...tseslint.configs.recommended,
  { rules: { '@typescript-eslint/no-unused-vars': ['error', { argsIgnorePattern: '^_' }] } },
);
