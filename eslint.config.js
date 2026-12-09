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

// 設計書 1.4 節の帳票 (pdf/)。紙面の組み立て (*-layout.ts、*-gyo.ts、ops.ts) は純粋な関数で、DB も pdfkit も node: も触らない。
// pdfkit を触ってよいのは draw.ts と render.ts だけ。どちらも DB・HTTP・外側の層は触らない。
const pdfOuterLayers = { group: ['**/db', '**/db/**', '**/usecase', '**/usecase/**', '**/web', '**/web/**'], message: 'pdf/ は外側の層を import しない。' };
const pdfCommonPaths = [
  { name: 'better-sqlite3', message: 'pdf/ は DB を触らない。値は usecase/ が組み立てて渡す。' },
  { name: 'hono', message: 'pdf/ は HTTP を触らない。' },
  { name: 'decimal.js', message: 'decimal.js を import してよいのは domain/decimal.ts だけ。' },
];
const pdfLayoutRestrictedImports = {
  paths: [...pdfCommonPaths, { name: 'pdfkit', message: 'pdfkit を触ってよいのは pdf/draw.ts と pdf/render.ts だけ。紙面の組み立ては表示リスト (ops) を返す純粋な関数にする。' }, ...nodeBuiltins.map((name) => ({ name, message: '紙面の組み立ては外の世界を触らない。' }))],
  patterns: [pdfOuterLayers, { group: ['node:*'], message: '紙面の組み立ては外の世界を触らない。' }],
};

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
    files: ['src/pdf/**/*.ts'],
    rules: { 'no-restricted-imports': ['error', pdfLayoutRestrictedImports] },
  },
  {
    files: ['src/pdf/draw.ts', 'src/pdf/render.ts'],
    rules: {
      'no-restricted-imports': ['error', { paths: pdfCommonPaths, patterns: [pdfOuterLayers] }],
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
