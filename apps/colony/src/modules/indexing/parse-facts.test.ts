import { describe, expect, it } from 'vitest'
import { parseFacts } from './parse-facts.ts'

const bytesOf = (text: string) => new TextEncoder().encode(text)

describe('parseFacts', () => {
  it('keeps the manifest of a package.json', async () => {
    const source = JSON.stringify(
      {
        name: '@acme/ui',
        version: '1.0.0',
        main: './src/index.ts',
        exports: { './components/*': './src/components/*.tsx', './internal/*': null },
        dependencies: { react: '^19.0.0' },
      },
      null,
      2,
    )
    const facts = await parseFacts('packages/ui/package.json', bytesOf(source))
    expect(facts.language).toBe('text')
    expect(facts.lines).toBe(source.split('\n').length)
    expect(facts.manifest).toEqual({
      name: '@acme/ui',
      main: './src/index.ts',
      exports: { './components/*': './src/components/*.tsx', './internal/*': null },
    })
  })

  it('reads a package.json at the repository root', async () => {
    const facts = await parseFacts('package.json', bytesOf('{"name":"root","module":"x.js"}'))
    expect(facts.manifest).toEqual({ name: 'root', module: 'x.js' })
  })

  it('leaves out fields of the wrong type', async () => {
    const facts = await parseFacts('package.json', bytesOf('{"name":3,"main":["a"],"types":""}'))
    expect(facts.manifest).toEqual({})
  })

  it('keeps only the size of a package.json that is not a JSON object', async () => {
    for (const source of ['{ "name": "broken",', '[1, 2]', 'null']) {
      const facts = await parseFacts('package.json', bytesOf(source))
      expect(facts.language).toBe('text')
      expect(facts.lines).toBe(1)
      expect(facts.manifest).toBeUndefined()
    }
  })

  it('reads no manifest from other JSON files', async () => {
    const facts = await parseFacts('config/package.json.bak', bytesOf('{"name":"x"}'))
    expect(facts.manifest).toBeUndefined()
    const other = await parseFacts('my-package.json', bytesOf('{"name":"x"}'))
    expect(other.manifest).toBeUndefined()
  })
})
