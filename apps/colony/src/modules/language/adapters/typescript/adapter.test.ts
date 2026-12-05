import { describe, expect, it } from 'vitest'
import type { PackageManifest } from '../../../world/facts.ts'
import type { WorkspacePackage } from '../../language-adapter.ts'
import { resolveImport } from './adapter.ts'

function workspaceOf(
  packages: Record<string, { dir: string; manifest: PackageManifest }>,
): Map<string, WorkspacePackage> {
  return new Map(Object.entries(packages))
}

describe('resolveImport', () => {
  it('resolves relative specifiers with extensions, .js names and folder indexes', () => {
    const files = new Set(['src/a.ts', 'src/b.tsx', 'src/lib/index.ts'])
    expect(resolveImport('./a', 'src/main.ts', files)).toBe('src/a.ts')
    expect(resolveImport('./a.js', 'src/main.ts', files)).toBe('src/a.ts')
    expect(resolveImport('./b.jsx', 'src/main.ts', files)).toBe('src/b.tsx')
    expect(resolveImport('../src/lib', 'src/main.ts', files)).toBe('src/lib/index.ts')
    expect(resolveImport('./missing', 'src/main.ts', files)).toBeUndefined()
  })

  it('leaves bare specifiers unresolved without a workspace', () => {
    const files = new Set(['packages/ui/src/index.ts'])
    expect(resolveImport('@acme/ui', 'apps/web/page.ts', files)).toBeUndefined()
  })

  it('resolves an exact "exports" subpath', () => {
    const files = new Set(['packages/ui/src/lib/utils.ts'])
    const workspace = workspaceOf({
      '@acme/ui': {
        dir: 'packages/ui',
        manifest: { exports: { './utils': './src/lib/utils.ts' } },
      },
    })
    expect(resolveImport('@acme/ui/utils', 'apps/web/page.ts', files, workspace)).toBe(
      'packages/ui/src/lib/utils.ts',
    )
  })

  it('resolves subpaths through "*" patterns, as in the issue', () => {
    const files = new Set([
      'packages/ui/src/components/button.tsx',
      'packages/ui/src/components/forms/input.tsx',
      'packages/ui/src/hooks/use-thing.ts',
      'packages/ui/src/lib/utils.ts',
    ])
    const workspace = workspaceOf({
      '@workspace/ui': {
        dir: 'packages/ui',
        manifest: {
          exports: {
            './globals.css': './src/styles/globals.css',
            './components/*': './src/components/*.tsx',
            './hooks/*': './src/hooks/*.ts',
            './lib/*': './src/lib/*.ts',
          },
        },
      },
    })
    const from = 'apps/web/src/page.tsx'
    expect(resolveImport('@workspace/ui/components/button', from, files, workspace)).toBe(
      'packages/ui/src/components/button.tsx',
    )
    expect(resolveImport('@workspace/ui/components/forms/input', from, files, workspace)).toBe(
      'packages/ui/src/components/forms/input.tsx',
    )
    expect(resolveImport('@workspace/ui/hooks/use-thing', from, files, workspace)).toBe(
      'packages/ui/src/hooks/use-thing.ts',
    )
    expect(resolveImport('@workspace/ui/lib/utils', from, files, workspace)).toBe(
      'packages/ui/src/lib/utils.ts',
    )
    // Not listed in "exports", so not importable, even though the file exists.
    expect(resolveImport('@workspace/ui/src/lib/utils', from, files, workspace)).toBeUndefined()
    expect(resolveImport('@workspace/ui', from, files, workspace)).toBeUndefined()
  })

  it('prefers the pattern with the longest prefix, wherever it is written', () => {
    const files = new Set(['packages/ui/src/any/icons/star.ts', 'packages/ui/src/icons/star.ts'])
    const workspace = workspaceOf({
      ui: {
        dir: 'packages/ui',
        manifest: { exports: { './*': './src/any/*.ts', './icons/*': './src/icons/*.ts' } },
      },
    })
    expect(resolveImport('ui/icons/star', 'app.ts', files, workspace)).toBe(
      'packages/ui/src/icons/star.ts',
    )
  })

  it('puts the match in every "*" of the target', () => {
    const files = new Set(['packages/ui/src/button/button.tsx'])
    const workspace = workspaceOf({
      ui: { dir: 'packages/ui', manifest: { exports: { './*': './src/*/*.tsx' } } },
    })
    expect(resolveImport('ui/button', 'app.ts', files, workspace)).toBe(
      'packages/ui/src/button/button.tsx',
    )
  })

  it('tries conditions in order, with "types" last, past targets that are not indexed', () => {
    const files = new Set(['packages/x/src/x.ts', 'packages/x/src/x.d.ts'])
    const workspace = workspaceOf({
      x: {
        dir: 'packages/x',
        manifest: {
          exports: {
            '.': { types: './src/x.d.ts', require: './dist/x.cjs', import: './src/x.ts' },
          },
        },
      },
    })
    expect(resolveImport('x', 'app.ts', files, workspace)).toBe('packages/x/src/x.ts')
  })

  it('follows nested conditions and fallback arrays', () => {
    const files = new Set(['packages/x/src/x.ts'])
    const workspace = workspaceOf({
      x: {
        dir: 'packages/x',
        manifest: {
          exports: { '.': { node: { import: ['./dist/x.mjs', './src/x.ts'] }, default: null } },
        },
      },
    })
    expect(resolveImport('x', 'app.ts', files, workspace)).toBe('packages/x/src/x.ts')
  })

  it('blocks a subpath mapped to null', () => {
    const files = new Set(['packages/ui/src/internal/secret.ts', 'packages/ui/src/open.ts'])
    const workspace = workspaceOf({
      ui: {
        dir: 'packages/ui',
        manifest: { exports: { './*': './src/*.ts', './internal/*': null } },
      },
    })
    expect(resolveImport('ui/open', 'app.ts', files, workspace)).toBe('packages/ui/src/open.ts')
    expect(resolveImport('ui/internal/secret', 'app.ts', files, workspace)).toBeUndefined()
  })

  it('reads a bare "exports" string or conditions object as the "." entry', () => {
    const files = new Set(['packages/a/src/index.ts', 'packages/b/src/main.ts'])
    const workspace = workspaceOf({
      a: { dir: 'packages/a', manifest: { exports: './src/index.ts' } },
      b: { dir: 'packages/b', manifest: { exports: { import: './src/main.ts' } } },
    })
    expect(resolveImport('a', 'app.ts', files, workspace)).toBe('packages/a/src/index.ts')
    expect(resolveImport('b', 'app.ts', files, workspace)).toBe('packages/b/src/main.ts')
    expect(resolveImport('a/src/index', 'app.ts', files, workspace)).toBeUndefined()
  })

  it('ignores targets that are not package-relative paths', () => {
    const files = new Set(['packages/a/src/index.ts', 'src/index.ts'])
    const workspace = workspaceOf({
      a: { dir: 'packages/a', manifest: { exports: { '.': ['../../src/index.ts', 'other-pkg'] } } },
    })
    expect(resolveImport('a', 'app.ts', files, workspace)).toBeUndefined()
  })

  it('resolves a bare name through "module", "main", "types" or an index', () => {
    const files = new Set([
      'packages/schema/src/index.ts',
      'packages/esm/lib/esm.ts',
      'packages/plain/index.ts',
      'packages/guess/src/index.tsx',
    ])
    const workspace = workspaceOf({
      '@acme/schema': { dir: 'packages/schema', manifest: { main: './src/index.ts' } },
      esm: { dir: 'packages/esm', manifest: { main: './dist/esm.js', module: 'lib/esm.js' } },
      plain: { dir: 'packages/plain', manifest: {} },
      guess: { dir: 'packages/guess', manifest: { main: 'dist/index.js' } },
    })
    expect(resolveImport('@acme/schema', 'app.ts', files, workspace)).toBe(
      'packages/schema/src/index.ts',
    )
    expect(resolveImport('esm', 'app.ts', files, workspace)).toBe('packages/esm/lib/esm.ts')
    expect(resolveImport('plain', 'app.ts', files, workspace)).toBe('packages/plain/index.ts')
    expect(resolveImport('guess', 'app.ts', files, workspace)).toBe('packages/guess/src/index.tsx')
  })

  it('resolves a subpath inside the package folder when there are no "exports"', () => {
    const files = new Set(['packages/kit/src/foo.ts', 'packages/kit/src/bar/index.ts'])
    const workspace = workspaceOf({ '@acme/kit': { dir: 'packages/kit', manifest: {} } })
    expect(resolveImport('@acme/kit/src/foo', 'app.ts', files, workspace)).toBe(
      'packages/kit/src/foo.ts',
    )
    expect(resolveImport('@acme/kit/src/bar', 'app.ts', files, workspace)).toBe(
      'packages/kit/src/bar/index.ts',
    )
    expect(resolveImport('@acme/kit/../kit/src/foo', 'app.ts', files, workspace)).toBeUndefined()
  })

  it('resolves a package at the repository root', () => {
    const files = new Set(['src/index.ts'])
    const workspace = workspaceOf({ root: { dir: '.', manifest: { main: 'src/index.ts' } } })
    expect(resolveImport('root', 'scripts/run.ts', files, workspace)).toBe('src/index.ts')
  })

  it('splits scoped names at the second slash and leaves unknown packages alone', () => {
    const files = new Set(['packages/a/src/index.ts', 'packages/a/b.ts'])
    const workspace = workspaceOf({
      '@acme/a': { dir: 'packages/a', manifest: { main: 'src/index.ts' } },
    })
    expect(resolveImport('@acme/a', 'app.ts', files, workspace)).toBe('packages/a/src/index.ts')
    expect(resolveImport('@acme/a/b', 'app.ts', files, workspace)).toBe('packages/a/b.ts')
    expect(resolveImport('@acme', 'app.ts', files, workspace)).toBeUndefined()
    expect(resolveImport('@other/a', 'app.ts', files, workspace)).toBeUndefined()
    expect(resolveImport('react', 'app.ts', files, workspace)).toBeUndefined()
    expect(resolveImport('node:fs', 'app.ts', files, workspace)).toBeUndefined()
  })
})
