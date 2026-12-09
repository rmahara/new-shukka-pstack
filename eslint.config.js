import { builtinModules } from 'node:module';
import tseslint from 'typescript-eslint';

// 設計書 1.3 節の層の規則。domain/ は純粋な計算と型だけを置く
const nodeBuiltins = builtinModules.filter((name) => !name.startsWith('_'));

const domainRestrictedImports = {
  paths: [
    { name: 'better-sqlite3', message: 'domain/ は DB を触らない。SQL は usecase/ に書く。' },
    { name: 'hono', message: 'domain/ は HTTP を触らない。' },
    { name: 'decimal.js', message: 'decimal.js を import してよいのは domain/decimal.ts だけ。Dec の関数を使う。' },
    ...nodeBuiltins.map((name) => ({ name, message: 'domain/ は時計・ファイルなどの外の世界を触らない。' })),
  ],
  patterns: [
    { group: ['node:*'], message: 'domain/ は時計・ファイルなどの外の世界を触らない。' },
    { group: ['**/db', '**/db/**', '**/usecase', '**/usecase/**', '**/web', '**/web/**', '**/pdf', '**/pdf/**'], message: 'domain/ は外側の層を import しない。' },
  ],
};

const domainRestrictedSyntax = [
  { selector: "MemberExpression[object.name='Math'][property.name='round']", message: 'Math.round は使わない。Dec の round を使う (0.5 は 0 から遠い方へ)。' },
  { selector: "CallExpression[callee.name='parseFloat']", message: 'parseFloat は使わない。parseDec を使う。' },
  { selector: "CallExpression[callee.property.name='toFixed']", message: 'Number#toFixed は使わない。Dec の toFixed を使う。' },
];

export default tseslint.config(
  { ignores: ['node_modules/**', 'coverage/**', 'dist/**'] },
  ...tseslint.configs.recommended,
  {
    files: ['src/domain/**/*.ts'],
    rules: {
      'no-restricted-imports': ['error', domainRestrictedImports],
      'no-restricted-syntax': ['error', ...domainRestrictedSyntax],
    },
  },
  {
    // decimal.js を包むファイルだけが decimal.js を import でき、Decimal の toFixed を呼べる
    files: ['src/domain/decimal.ts'],
    rules: {
      'no-restricted-imports': ['error', { ...domainRestrictedImports, paths: domainRestrictedImports.paths.filter((p) => p.name !== 'decimal.js') }],
      'no-restricted-syntax': ['error', ...domainRestrictedSyntax.filter((r) => !r.selector.includes('toFixed'))],
    },
  },
);
