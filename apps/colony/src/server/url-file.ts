import { chmodSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'

const FILE_MODE = 0o600
const DIR_MODE = 0o700

// Writes the page's URL, token included, so local tools such as a Herdr web
// view mod can open the page. The token opens the terminal dock, so only the
// user may read the file or change its folder. The file holds the URL alone,
// with no newline, and is replaced in one step so a reader never sees half.
export function writeUrlFile(path: string, url: string): void {
  const dir = dirname(path)
  mkdirSync(dir, { recursive: true, mode: DIR_MODE })
  chmodSync(dir, DIR_MODE)
  const temp = `${path}.${process.pid}.tmp`
  rmSync(temp, { force: true })
  try {
    // `wx` refuses to follow anything already at the temporary path.
    writeFileSync(temp, url, { mode: FILE_MODE, flag: 'wx' })
    chmodSync(temp, FILE_MODE)
    renameSync(temp, path)
  } catch (error) {
    rmSync(temp, { force: true })
    throw error
  }
}
