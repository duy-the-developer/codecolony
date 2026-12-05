import type { PackageManifest } from '../world/facts.ts'

// Reads package.json files, so imports of a repository's own packages
// (`@scope/pkg`, `@scope/pkg/sub/path`) resolve to the files they name.

// In the rules version (registry.ts): bump it when the fields read change,
// so cached package.json facts are read again.
export const PACKAGE_MANIFEST_READER = { id: 'package-manifest', version: 1 } as const

export function isPackageManifest(path: string): boolean {
  return path === 'package.json' || path.endsWith('/package.json')
}

// The manifest a package.json holds, or undefined when it is not a JSON
// object. Fields of the wrong type are left out.
export function parsePackageManifest(source: string): PackageManifest | undefined {
  let raw: unknown
  try {
    raw = JSON.parse(source)
  } catch {
    return undefined
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const fields = raw as Record<string, unknown>
  const manifest: PackageManifest = {}
  if (typeof fields.name === 'string' && fields.name) manifest.name = fields.name
  if (fields.exports !== undefined) manifest.exports = fields.exports
  for (const key of ['main', 'module', 'types'] as const) {
    const value = fields[key]
    if (typeof value === 'string' && value) manifest[key] = value
  }
  return manifest
}
