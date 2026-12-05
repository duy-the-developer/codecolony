import { createRequire } from 'node:module'
import { extname, posix } from 'node:path'
import type { Node } from 'web-tree-sitter'
import type { SymbolKind } from '../../../world/facts.ts'
import type { LanguageAdapter, WorkspacePackage } from '../../language-adapter.ts'
import { resolveLspMemoryBudget } from '../../lsp.ts'

// TypeScript and JavaScript: tree-sitter-typescript for the parser side,
// typescript-language-server for the semantic side.

const require = createRequire(import.meta.url)

const SYMBOLS = `
(function_declaration name: (identifier) @name) @definition.function
(generator_function_declaration name: (identifier) @name) @definition.function
(class_declaration name: (type_identifier) @name) @definition.class
(abstract_class_declaration name: (type_identifier) @name) @definition.class
(method_definition name: [(property_identifier) (private_property_identifier)] @name) @definition.method
(abstract_method_signature name: (property_identifier) @name) @definition.method
(interface_declaration name: (type_identifier) @name) @definition.interface
(type_alias_declaration name: (type_identifier) @name) @definition.type
(enum_declaration name: (identifier) @name) @definition.enum
(internal_module name: (identifier) @name) @definition.namespace
(variable_declarator name: (identifier) @name) @definition.variable
`

const IMPORTS = `
(import_statement source: (string) @import.source) @import
(import_statement (import_clause (identifier) @import.name)) @import
(import_statement (import_clause (named_imports (import_specifier alias: (identifier) @import.name)))) @import
(import_statement (import_clause (named_imports (import_specifier !alias name: (identifier) @import.name)))) @import
(import_statement (import_clause (namespace_import (identifier) @import.name))) @import
(export_statement source: (string) @import.source) @import
(call_expression function: (import) arguments: (arguments . (string) @import.source)) @import
((call_expression
  function: (identifier) @_require
  arguments: (arguments . (string) @import.source)) @import
  (#eq? @_require "require"))
`

const CALLS = `
(call_expression function: (identifier) @call.name) @call
(call_expression function: (member_expression property: (property_identifier) @call.name) @call.member) @call
(new_expression constructor: (identifier) @call.name) @call
`

const BRANCHES = new Set([
  'if_statement',
  'for_statement',
  'for_in_statement',
  'while_statement',
  'do_statement',
  'switch_case',
  'catch_clause',
  'ternary_expression',
])
const LOGICAL = new Set(['&&', '||', '??'])

const FUNCTION_VALUES = new Set(['arrow_function', 'function_expression', 'generator_function'])
const TOP_LEVEL = new Set(['program', 'export_statement'])

// Order matters: a specifier ending in .js may name a .ts source.
const SOURCE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.d.ts', '.js', '.jsx', '.mjs', '.cjs']
const JS_TO_TS: Record<string, string[]> = {
  '.js': ['.ts', '.tsx'],
  '.jsx': ['.tsx'],
  '.mjs': ['.mts'],
  '.cjs': ['.cts'],
}

function symbolKind(suffix: string, node: Node): SymbolKind | undefined {
  if (suffix !== 'variable') return suffix as SymbolKind
  // A const holding a function is a function; other variables count only at
  // file top level, so locals do not crowd the map.
  const value = node.childForFieldName('value')
  if (value && FUNCTION_VALUES.has(value.type)) return 'function'
  return TOP_LEVEL.has(node.parent?.parent?.type ?? '') ? 'variable' : undefined
}

function isExported(declaration: Node): boolean {
  const holder = declaration.type === 'variable_declarator' ? declaration.parent : declaration
  return holder?.parent?.type === 'export_statement'
}

// A relative specifier names a file next to the importer; any other names a
// package, which resolves only when it is one of the repository's own
// (`workspace`), through its package.json.
export function resolveImport(
  specifier: string,
  fromPath: string,
  files: ReadonlySet<string>,
  workspace?: ReadonlyMap<string, WorkspacePackage>,
): string | undefined {
  if (specifier.startsWith('./') || specifier.startsWith('../')) {
    return findSourceFile(posix.normalize(posix.join(posix.dirname(fromPath), specifier)), files)
  }
  return workspace ? resolvePackageImport(specifier, files, workspace) : undefined
}

// The file a path names as TypeScript finds it: as written, as the .ts
// source of a .js name, with a source extension, or as a folder's index.
function findSourceFile(base: string, files: ReadonlySet<string>): string | undefined {
  const candidates = [base]
  const ext = extname(base)
  for (const swap of JS_TO_TS[ext] ?? []) candidates.push(base.slice(0, -ext.length) + swap)
  for (const source of SOURCE_EXTENSIONS) candidates.push(base + source)
  for (const source of SOURCE_EXTENSIONS) candidates.push(`${base}/index${source}`)
  return candidates.find((candidate) => files.has(candidate))
}

// `@scope/pkg`, `pkg`, or either followed by a subpath. With "exports", only
// the subpaths it lists resolve, as in Node; without, the subpath is a path
// inside the package folder and the bare name is its entry point.
function resolvePackageImport(
  specifier: string,
  files: ReadonlySet<string>,
  workspace: ReadonlyMap<string, WorkspacePackage>,
): string | undefined {
  const segments = specifier.split('/')
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..')) {
    return undefined
  }
  const nameLength = specifier.startsWith('@') ? 2 : 1
  if (segments.length < nameLength) return undefined
  const pkg = workspace.get(segments.slice(0, nameLength).join('/'))
  if (!pkg) return undefined
  const subpath = segments.slice(nameLength).join('/')
  const { manifest } = pkg
  let targets: string[]
  if (manifest.exports !== undefined) {
    targets = listExportTargets(manifest.exports, subpath ? `./${subpath}` : '.')
  } else if (subpath) {
    targets = [subpath]
  } else {
    targets = [manifest.module, manifest.main, manifest.types, 'index', 'src/index'].filter(
      (target): target is string => target !== undefined,
    )
  }
  for (const target of targets) {
    const found = findSourceFile(posix.join(pkg.dir, target), files)
    if (found) return found
  }
  return undefined
}

// The targets "exports" maps a subpath ("." or "./x") to, best first, as
// Node's PACKAGE_EXPORTS_RESOLVE picks them: an exact key, else the "*"
// pattern with the longest prefix, its match put in for every "*" of the
// target. Conditions are not chosen but all tried in written order, "types"
// last, so a map lands on code before declarations; the caller takes the
// first target that is an indexed file, so one into an unindexed dist/
// falls through. A null target blocks the subpath.
function listExportTargets(exports: unknown, key: string): string[] {
  const subpaths =
    isJsonObject(exports) && Object.keys(exports).some((name) => name.startsWith('.'))
      ? exports
      : { '.': exports }
  if (!key.includes('*') && Object.hasOwn(subpaths, key)) {
    return listConditionTargets(subpaths[key])
  }
  let best: { pattern: string; match: string } | undefined
  for (const pattern of Object.keys(subpaths)) {
    const star = pattern.indexOf('*')
    if (star < 0 || pattern.indexOf('*', star + 1) >= 0) continue
    const prefix = pattern.slice(0, star)
    const suffix = pattern.slice(star + 1)
    if (key.length < pattern.length || !key.startsWith(prefix) || !key.endsWith(suffix)) continue
    if (best && !isBetterPattern(pattern, best.pattern)) continue
    best = { pattern, match: key.slice(prefix.length, key.length - suffix.length) }
  }
  if (!best) return []
  const { pattern, match } = best
  return listConditionTargets(subpaths[pattern]).map((target) => target.replaceAll('*', match))
}

// Node's PATTERN_KEY_COMPARE: the longer part before "*" wins, then the
// longer pattern.
function isBetterPattern(pattern: string, than: string): boolean {
  const star = pattern.indexOf('*')
  const thanStar = than.indexOf('*')
  return star !== thanStar ? star > thanStar : pattern.length > than.length
}

// Every package-relative path a target names: a string, an array of
// fallbacks, or an object of conditions. Only "./" paths are package files.
function listConditionTargets(target: unknown): string[] {
  if (typeof target === 'string') return target.startsWith('./') ? [target] : []
  if (Array.isArray(target)) return target.flatMap(listConditionTargets)
  if (!isJsonObject(target)) return []
  const conditions = Object.keys(target).filter((condition) => condition !== 'types')
  if (Object.hasOwn(target, 'types')) conditions.push('types')
  return conditions.flatMap((condition) => listConditionTargets(target[condition]))
}

function isJsonObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export const typescriptAdapter: LanguageAdapter = {
  id: 'typescript',
  version: 1,
  extensions: ['.ts', '.tsx', '.mts', '.cts', '.js', '.jsx', '.mjs', '.cjs'],
  grammar(path) {
    // The TypeScript grammar rejects JSX, and the TSX grammar rejects <T>x
    // casts, so plain TypeScript keeps its own grammar.
    const ext = extname(path)
    const name = ext === '.ts' || ext === '.mts' || ext === '.cts' ? 'typescript' : 'tsx'
    return require.resolve(`tree-sitter-typescript/tree-sitter-${name}.wasm`)
  },
  queries: { symbols: SYMBOLS, imports: IMPORTS, calls: CALLS },
  isBranch(type, node) {
    if (BRANCHES.has(type)) return true
    if (type !== 'binary_expression') return false
    return LOGICAL.has(node().childForFieldName('operator')?.type ?? '')
  },
  symbolKind,
  isExported,
  isTypeOnlyImport(statement) {
    return statement.children.some((child) => child?.type === 'type')
  },
  resolveImport,
  languageServer: {
    command: () => [
      process.execPath,
      require.resolve('typescript-language-server/lib/cli.mjs'),
      '--stdio',
    ],
    languageId(path) {
      const ext = extname(path)
      if (ext === '.tsx') return 'typescriptreact'
      if (ext === '.jsx') return 'javascriptreact'
      if (ext === '.js' || ext === '.mjs' || ext === '.cjs') return 'javascript'
      return 'typescript'
    },
    initializationOptions: () => ({
      tsserver: { path: require.resolve('typescript/lib/tsserver.js') },
      maxTsServerMemory: resolveLspMemoryBudget().serverMemoryMb,
      preferences: { includeCompletionsForModuleExports: false },
    }),
  },
}
