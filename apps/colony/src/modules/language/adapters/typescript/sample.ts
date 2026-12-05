import type { AdapterSample } from '../../contract-samples.ts'

// The TypeScript adapter's contract sample: a tiny synthetic repository and
// what the adapter must find in it.

export const typescriptSample: AdapterSample = {
  files: {
    'src/math.ts': [
      'export function add(a: number, b: number): number {',
      '  return a + b',
      '}',
      '',
      'export class Calc {',
      '  total = 0',
      '  plus(n: number): number {',
      '    this.total = add(this.total, n)',
      '    return this.total',
      '  }',
      '}',
      '',
    ].join('\n'),
    'src/types.ts': [
      'export interface Point { x: number; y: number }',
      'export type Id = string',
      'export enum Color { Red, Green }',
      '',
    ].join('\n'),
    'src/app.ts': [
      "import { add, Calc } from './math'",
      "import type { Point } from './types.ts'",
      '',
      'export function run(p: Point): number {',
      '  const calc = new Calc()',
      '  if (p.x > 0 && p.y > 0) calc.plus(p.x)',
      '  return add(p.x, p.y)',
      '}',
      '',
      'export async function load(): Promise<unknown> {',
      "  const res = await fetch('/api/points')",
      '  return res.json()',
      '}',
      '',
    ].join('\n'),
    // Two packages of the repository, imported by name: one through its
    // "main", one through a subpath of its "exports" whose "types" names an
    // unindexed dist/ file.
    'src/greeting.ts': [
      "import { greet } from '@sample/greet'",
      "import { upper } from '@sample/strings/case'",
      '',
      'export function welcome(name: string): string {',
      '  return upper(greet(name))',
      '}',
      '',
    ].join('\n'),
    'packages/greet/package.json': JSON.stringify({
      name: '@sample/greet',
      main: './src/index.ts',
    }),
    'packages/greet/src/index.ts': [
      'export function greet(name: string): string {',
      "  return 'hi ' + name",
      '}',
      '',
    ].join('\n'),
    'packages/strings/package.json': JSON.stringify({
      name: '@sample/strings',
      exports: { './case': { types: './dist/case.d.ts', import: './src/case.ts' } },
    }),
    'packages/strings/src/case.ts': [
      'export function upper(text: string): string {',
      '  return text.toUpperCase()',
      '}',
      '',
    ].join('\n'),
    'src/server.ts': [
      'export function handle(pathname: string): string {',
      "  if (pathname === '/api/points') return 'points'",
      "  return 'none'",
      '}',
      '',
    ].join('\n'),
  },
  symbols: [
    { path: 'src/math.ts', name: 'add', kind: 'function', exported: true, lines: [1, 3] },
    { path: 'src/math.ts', name: 'Calc', kind: 'class', exported: true, lines: [5, 11] },
    { path: 'src/math.ts', name: 'plus', container: 'Calc', kind: 'method', lines: [7, 10] },
    { path: 'src/types.ts', name: 'Point', kind: 'interface', exported: true },
    { path: 'src/types.ts', name: 'Id', kind: 'type', exported: true },
    { path: 'src/types.ts', name: 'Color', kind: 'enum', exported: true },
    { path: 'src/app.ts', name: 'run', kind: 'function', exported: true, complexity: 2 },
    { path: 'src/app.ts', name: 'load', kind: 'function', exported: true },
  ],
  imports: [
    { from: 'src/app.ts', to: 'src/math.ts' },
    { from: 'src/app.ts', to: 'src/types.ts', typeOnly: true },
    { from: 'src/greeting.ts', to: 'packages/greet/src/index.ts' },
    { from: 'src/greeting.ts', to: 'packages/strings/src/case.ts' },
  ],
  calls: [
    { from: 'src/app.ts#run', to: 'src/math.ts#add' },
    { from: 'src/app.ts#run', to: 'src/math.ts#Calc' },
    { from: 'src/math.ts#Calc.plus', to: 'src/math.ts#add' },
    { from: 'src/greeting.ts#welcome', to: 'packages/greet/src/index.ts#greet' },
    { from: 'src/greeting.ts#welcome', to: 'packages/strings/src/case.ts#upper' },
  ],
  // A member call only a language server can resolve.
  semanticCalls: [
    { from: 'src/app.ts#run', to: 'src/math.ts#Calc.plus' },
    { from: 'src/app.ts#run', to: 'src/math.ts#add' },
  ],
  transports: [
    { path: 'src/app.ts', kind: 'http-client', target: '/api/points' },
    { path: 'src/server.ts', kind: 'http-route', target: '/api/points' },
  ],
  http: [{ from: 'src/app.ts', to: 'src/server.ts' }],
}
