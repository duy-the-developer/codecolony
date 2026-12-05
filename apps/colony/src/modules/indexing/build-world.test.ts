import { describe, expect, it } from 'vitest'
import { worldFromResponse } from '../wire/world-decoder.ts'
import { createWorldEncoder } from '../wire/world-encoder.ts'
import type { FileFacts, ImportFact, PackageManifest, SymbolFact } from '../world/facts.ts'
import type { WorldResponse } from '../world/world-types.ts'
import { buildWorld } from './build-world.ts'
import type { IndexedFile } from './repo.ts'

function symbol(name: string, container?: string): SymbolFact {
  const made: SymbolFact = {
    name,
    kind: container ? 'method' : 'class',
    range: { start: 1, end: 3 },
    at: { line: 1, column: 0 },
    exported: true,
    complexity: 0,
  }
  if (container) made.container = container
  return made
}

function file(path: string, symbols: SymbolFact[] = []): IndexedFile {
  const facts: FileFacts = {
    language: 'typescript',
    lines: 10,
    complexity: 0,
    symbols,
    imports: [],
    calls: [],
    transports: [],
  }
  return { path, sha: path, facts }
}

function importOf(specifier: string, names: string[] = []): ImportFact {
  return { specifier, names, line: 1, typeOnly: false }
}

function source(path: string, imports: ImportFact[], symbols: SymbolFact[] = []): IndexedFile {
  const made = file(path, symbols)
  made.facts.imports = imports
  return made
}

function manifest(path: string, fields: PackageManifest): IndexedFile {
  const made = file(path)
  made.facts.language = 'text'
  made.facts.manifest = fields
  return made
}

// A pnpm monorepo shaped like issue #107: apps import a UI package only
// through subpaths of its "exports", and a schema package by bare name.
function makeMonorepo(): IndexedFile[] {
  return [
    file('pnpm-workspace.yaml'),
    manifest('package.json', { name: 'monorepo' }),
    manifest('apps/web/package.json', { name: '@workspace/web' }),
    source('apps/web/src/page.tsx', [
      importOf('@workspace/ui/components/button', ['Button']),
      importOf('@workspace/ui/hooks/use-thing', ['useThing']),
      importOf('@workspace/ui/lib/utils', ['cn']),
      importOf('@workspace/schema', ['parseClaim']),
      importOf('react', ['useState']),
    ]),
    manifest('apps/api/package.json', { name: '@workspace/api' }),
    source('apps/api/src/server.ts', [importOf('@workspace/schema', ['parseClaim'])]),
    manifest('packages/ui/package.json', {
      name: '@workspace/ui',
      exports: {
        './globals.css': './src/styles/globals.css',
        './components/*': './src/components/*.tsx',
        './hooks/*': './src/hooks/*.ts',
        './lib/*': './src/lib/*.ts',
      },
    }),
    source('packages/ui/src/components/button.tsx', [importOf('../lib/utils', ['cn'])]),
    file('packages/ui/src/hooks/use-thing.ts'),
    file('packages/ui/src/lib/utils.ts'),
    manifest('packages/schema/package.json', { name: '@workspace/schema', main: './src/index.ts' }),
    file('packages/schema/src/index.ts'),
    manifest('services/claims/package.json', { name: '@workspace/claims' }),
    source('services/claims/src/main.ts', [importOf('@workspace/schema/src/index', [])]),
  ]
}

function importsOf(files: IndexedFile[]): string[] {
  const { edges } = buildWorld([
    { name: 'demo', repos: [{ name: 'app', root: '/app', commit: 'abc', files }] },
  ])
  const prefix = 'project:demo/app/'
  return edges
    .filter((edge) => edge.kind === 'import')
    .map((edge) => `${edge.from.slice(prefix.length)} -> ${edge.to.slice(prefix.length)}`)
    .sort()
}

describe('buildWorld', () => {
  it('links imports of workspace packages by subpath and by bare name', () => {
    expect(importsOf(makeMonorepo())).toEqual([
      'apps/api/src/server.ts -> packages/schema/src/index.ts',
      'apps/web/src/page.tsx -> packages/schema/src/index.ts',
      'apps/web/src/page.tsx -> packages/ui/src/components/button.tsx',
      'apps/web/src/page.tsx -> packages/ui/src/hooks/use-thing.ts',
      'apps/web/src/page.tsx -> packages/ui/src/lib/utils.ts',
      'packages/ui/src/components/button.tsx -> packages/ui/src/lib/utils.ts',
      'services/claims/src/main.ts -> packages/schema/src/index.ts',
    ])
  })

  it('links calls to names imported from a workspace package', () => {
    const files = [
      manifest('packages/schema/package.json', { name: '@workspace/schema', main: 'src/index.ts' }),
      file('packages/schema/src/index.ts', [symbol('parseClaim')]),
      source('apps/api/src/server.ts', [importOf('@workspace/schema', ['parseClaim'])]),
    ]
    files[2]?.facts.calls.push({ callee: 'parseClaim', line: 3, bare: true })
    const { edges } = buildWorld([
      { name: 'demo', repos: [{ name: 'app', root: '/app', commit: 'abc', files }] },
    ])
    expect(edges.filter((edge) => edge.kind === 'call')).toMatchObject([
      {
        from: 'project:demo/app/apps/api/src/server.ts',
        to: 'project:demo/app/packages/schema/src/index.ts#parseClaim',
      },
    ])
  })

  it('links no import of a package name two manifests claim', () => {
    const files = [
      ...makeMonorepo(),
      manifest('templates/schema/package.json', { name: '@workspace/schema', main: 'index.ts' }),
      file('templates/schema/index.ts'),
    ]
    const imports = importsOf(files)
    expect(imports.filter((edge) => edge.includes('schema'))).toEqual([])
    expect(imports).toContain('apps/web/src/page.tsx -> packages/ui/src/components/button.tsx')
  })

  it('puts every node after its parent, as the wire format needs', () => {
    // Files listed deepest first, in folders, subfolders and packages.
    const files = [
      file('src/web/deep/z.ts', [symbol('Z'), symbol('run', 'Z')]),
      file('src/web/a.ts'),
      file('src/b.ts'),
      file('packages/core/lib/c.ts', [symbol('C')]),
      file('packages/core/package.json'),
      file('README.md'),
    ]
    const { nodes, edges } = buildWorld([
      { name: 'demo', repos: [{ name: 'app', root: '/app', commit: 'abc', files }] },
    ])
    const world = { version: 1, indexedAt: '', languages: {}, nodes, edges }

    const state = worldFromResponse(
      JSON.parse(createWorldEncoder().encodeWorld(world)) as WorldResponse,
    )
    expect(state.world.nodes.map((node) => node.id)).toEqual(
      nodes.filter((node) => node.kind !== 'symbol').map((node) => node.id),
    )
  })
})
