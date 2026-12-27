import test from 'node:test'
import assert from 'node:assert/strict'
import { resolvePowerShellCommand } from '../desktop/powershell.mjs'

const seven = 'C:\\Program Files\\PowerShell\\7\\pwsh.exe'
const builtIn = 'C:\\Windows\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'

test('PowerShell 7 is preferred and Windows PowerShell remains the fallback', () => {
  assert.equal(resolvePowerShellCommand({ env: {}, exists: () => true }), seven)
  assert.equal(resolvePowerShellCommand({ env: {}, exists: (file) => file !== seven }), builtIn)
  assert.equal(resolvePowerShellCommand({ env: {}, exists: () => false }), 'powershell.exe')
})

test('PowerShell paths follow the Windows folders, whatever the case of their names', () => {
  const env = { programfiles: 'E:\\Apps', windir: 'D:\\Win' }
  assert.equal(resolvePowerShellCommand({ env, exists: () => true }), 'E:\\Apps\\PowerShell\\7\\pwsh.exe')
  assert.equal(
    resolvePowerShellCommand({ env, exists: (file) => file.startsWith('D:') }),
    'D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe',
  )
  // A 32-bit process sees "Program Files (x86)" in ProgramFiles.
  assert.equal(
    resolvePowerShellCommand({
      env: { ProgramFiles: 'C:\\Program Files (x86)', ProgramW6432: 'C:\\Program Files' },
      exists: () => true,
    }),
    seven,
  )
})
