import {
  chmodSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { writeUrlFile } from './url-file.ts'

const URL_A = 'http://127.0.0.1:4320/#token=first'
const URL_B = 'http://127.0.0.1:4320/#token=second'

const mode = (path: string) => statSync(path).mode & 0o777

describe('writeUrlFile', () => {
  let root: string
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'codecolony-url-'))
  })
  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('creates missing folders and writes only the URL', () => {
    const path = join(root, 'cache', 'codecolony', 'url')
    writeUrlFile(path, URL_A)
    expect(readFileSync(path, 'utf8')).toBe(URL_A)
  })

  it('lets only the user read the file and its folder', () => {
    const path = join(root, 'codecolony', 'url')
    writeUrlFile(path, URL_A)
    expect(mode(path)).toBe(0o600)
    expect(mode(join(root, 'codecolony'))).toBe(0o700)
  })

  it('tightens a file and folder that were open to others', () => {
    const dir = join(root, 'codecolony')
    const path = join(dir, 'url')
    writeUrlFile(path, URL_A)
    chmodSync(dir, 0o755)
    chmodSync(path, 0o644)
    writeUrlFile(path, URL_B)
    expect(mode(path)).toBe(0o600)
    expect(mode(dir)).toBe(0o700)
  })

  it('replaces the previous run and leaves no temporary file', () => {
    const path = join(root, 'url')
    writeUrlFile(path, URL_A)
    writeUrlFile(path, URL_B)
    expect(readFileSync(path, 'utf8')).toBe(URL_B)
    expect(readdirSync(root)).toEqual(['url'])
  })

  it('clears a temporary file a crashed run left behind', () => {
    const path = join(root, 'url')
    writeFileSync(`${path}.${process.pid}.tmp`, 'stale')
    writeUrlFile(path, URL_A)
    expect(readFileSync(path, 'utf8')).toBe(URL_A)
    expect(readdirSync(root)).toEqual(['url'])
  })
})
