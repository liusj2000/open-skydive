import { chmodSync, lstatSync, readdirSync, rmdirSync, unlinkSync } from 'node:fs'
import { join } from 'node:path'

// fs.rmSync() in Electron's Node 24 treats a Windows junction as a normal directory and
// deletes the files it points to. It also fails on read-only files. This removes links as links.
export function removeTree(path) {
  const info = lstatSync(path, { throwIfNoEntry: false })
  if (!info) return
  if (info.isDirectory() && !info.isSymbolicLink()) {
    for (const name of readdirSync(path)) removeTree(join(path, name))
    return rmdirSync(path)
  }
  try {
    unlinkSync(path)
  } catch (error) {
    if (process.platform !== 'win32' || info.isSymbolicLink() || !['EPERM', 'EACCES'].includes(error.code))
      throw error
    chmodSync(path, 0o666)
    unlinkSync(path)
  }
}
