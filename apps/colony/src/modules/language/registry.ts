import { extname } from 'node:path'
import { pythonAdapter } from './adapters/python/adapter.ts'
import { typescriptAdapter } from './adapters/typescript/adapter.ts'
import { typescriptHttpDetector } from './adapters/typescript/http-detector.ts'
import type { LanguageAdapter, TransportDetector } from './language-adapter.ts'
import { PACKAGE_MANIFEST_READER } from './package-manifest.ts'

// The registry: every language adapter and transport detector Code Colony
// ships. Adding a language is one entry here plus its folder.

export const LANGUAGE_ADAPTERS: readonly LanguageAdapter[] = [typescriptAdapter, pythonAdapter]

export const TRANSPORT_DETECTORS: readonly TransportDetector[] = [typescriptHttpDetector]

const byExtension = new Map<string, LanguageAdapter>()
for (const adapter of LANGUAGE_ADAPTERS) {
  for (const ext of adapter.extensions) {
    const taken = byExtension.get(ext)
    if (taken) throw new Error(`${ext} is claimed by both ${taken.id} and ${adapter.id}`)
    byExtension.set(ext, adapter)
  }
}

export function findAdapter(path: string): LanguageAdapter | undefined {
  return byExtension.get(extname(path))
}

// Changes when any adapter, detector or the package.json reader changes, so
// cached facts are re-read.
export const RULES_VERSION = [...LANGUAGE_ADAPTERS, ...TRANSPORT_DETECTORS, PACKAGE_MANIFEST_READER]
  .map(({ id, version }) => `${id}@${version}`)
  .join(',')
