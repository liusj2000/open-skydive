import test from 'node:test'
import assert from 'node:assert/strict'
import { randomBytes } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { extractZip } from '../desktop/archive.mjs'
import { writeZip } from '../tools/zip.mjs'

test('writeZip output is reproducible and extracts to the same files', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'skydive-zip-'))
  try {
    const files = {
      'a.txt': Buffer.from('text '.repeat(5000)),
      'empty.bin': Buffer.alloc(0),
      'sub folder/random.bin': randomBytes(70000),
      'sub folder/deep/中文.txt': Buffer.from('ok'),
    }
    const source = join(dir, 'source')
    mkdirSync(join(source, 'sub folder/deep'), { recursive: true })
    for (const [name, data] of Object.entries(files)) writeFileSync(join(source, name), data)

    const zip = join(dir, 'one.zip')
    assert.equal(writeZip(source, zip, 'App-1.0'), 4)
    writeZip(source, join(dir, 'two.zip'), 'App-1.0')
    assert.deepEqual(readFileSync(zip), readFileSync(join(dir, 'two.zip')))
    assert.throws(() => writeZip(source, zip, 'App-1.0'), { code: 'EEXIST' })

    const out = join(dir, 'out')
    mkdirSync(out)
    await extractZip(zip, out, { size: statSync(zip).size })
    for (const [name, data] of Object.entries(files)) assert.deepEqual(readFileSync(join(out, 'App-1.0', name)), data)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
