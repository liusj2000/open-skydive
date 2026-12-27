import { statSync, symlinkSync } from 'node:fs'

// Windows lets only privileged accounts create symbolic links. Directories get a
// junction instead, which needs no privilege. Returns false if a file link is refused.
export function tryLink(target, path) {
  try {
    symlinkSync(target, path)
    return true
  } catch (err) {
    if (process.platform !== 'win32' || (err.code !== 'EPERM' && err.code !== 'EACCES')) throw err
  }
  if (!statSync(target, { throwIfNoEntry: false })?.isDirectory()) return false
  symlinkSync(target, path, 'junction')
  return true
}
