// Finds PowerShell for the fixed scripts that the Windows build runs.
import { existsSync } from 'node:fs'
import { win32 } from 'node:path'

function readWindowsEnv(env, names) {
  for (const name of names) {
    const key = Object.keys(env || {}).find((k) => k.toLowerCase() === name.toLowerCase())
    const value = key && env[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
}

// PowerShell 7 first, then the Windows PowerShell that ships with the system.
// Full paths only: a file with the same name in the working directory must not win.
// The scripts must run on both, so they avoid syntax newer than PowerShell 2.0.
export function resolvePowerShellCommand({ env = process.env, exists = existsSync } = {}) {
  const programs = readWindowsEnv(env, ['ProgramW6432', 'ProgramFiles']) || 'C:\\Program Files'
  const root = readWindowsEnv(env, ['SystemRoot', 'WINDIR']) || 'C:\\Windows'
  return (
    [
      win32.join(programs, 'PowerShell', '7', 'pwsh.exe'),
      win32.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    ].find((file) => exists(file)) || 'powershell.exe'
  )
}
