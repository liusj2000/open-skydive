import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'
import { extractTarBz2, extractZip, safeEntryPath } from '../desktop/archive.mjs'

// Written by GNU tar and bzip2, so the reader is not tested against itself.
// Holds 300000 zero bytes, runs around bzip2's limits, an empty file and a name over 100 characters.
const PACK =
  'QlpoOTFBWSZTWUeNenUAC6hfme6QQAP/gEAEHAh+r95wQgACAg4AhAgwAZtNrEEVE00pmpozUyNG0IB+qNMgNHqDEk1MaQAHqAAaAAACpKaQIyeiIzQg8JND1MaJoep4flvaHUwquxTlGAyY7bNN0kkiGLnIJIBdvREBHBXtiJDBJgC97ANfCJQnZpEwMqMAPrs22QiQ3dOMk4aocIY4fvI8UikPQjk7Wa1M/y27i6xSWrQa/j16haohdJQUMvj5PRGlKq1A68WtbVkSS2FrXGN8HYVEwDqc7PmYmkImhGYlgVB0tANopi4SFzOT1OTQM5yxrZZJa5hAmaTEaihMA7W/bTgh6AlE8JlytlstUvvhvI21FPHnubkir/Ij6EZ4syZrnVveumL6Ew4M6RZph6MA5lKaiM3neRfGISzRi41pcUjQuI6ffWw9rnL+67kOcUyZswJjhAyoSS19xdtmgEvdd34h1aGoEhZ9YV/2EdOERUFDZd/i7kinChII8a9OoA=='
// One file named pack/../../evil.txt.
const ESCAPE =
  'QlpoOTFBWSZTWeBkO6sAADRdgMmAQAHtAAACaixfQAgIIABUNFDTaRkxA0bIJJIaaaMgDQaUgcVRakMyWVJwGjB4hgaRIj04m8T2EauAoeeRjalXFbntpqLfhNVZulYSQiwLuSKcKEhwMh3VgA=='
// A symbolic link that points outside the directory.
const LINK =
  'QlpoOTFBWSZTWbqzpMsAAC9bgMiAQAH3AAiALi3eAACIIABUUAAIYDQ1BkkZMmnkmgAaV1sBK8Et20RIQgSgCMqmaPBegIq4h1KTW7Miyhy2c8De6rMLXC43RmUn4u5IpwoSF1Z0mWA='

async function inFolder(run) {
  const root = mkdtempSync(join(tmpdir(), 'skydive-archive-'))
  const dest = join(root, 'a', 'b')
  mkdirSync(dest, { recursive: true })
  try {
    await run({
      root,
      dest,
      save(data) {
        const file = join(root, 'archive')
        writeFileSync(file, data)
        return file
      },
    })
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
}

function zip(entries) {
  const local = []
  const central = []
  let offset = 0
  for (const { name, data = '', method = 8, flags = 0, crc } of entries) {
    const bytes = Buffer.from(data)
    const packed = method === 8 ? deflateRawSync(bytes) : bytes
    const path = Buffer.from(name)
    const fields = Buffer.alloc(26)
    fields.writeUInt16LE(20, 0)
    fields.writeUInt16LE(flags, 2)
    fields.writeUInt16LE(method, 4)
    fields.writeUInt32LE(crc ?? crc32(bytes), 10)
    fields.writeUInt32LE(packed.length, 14)
    fields.writeUInt32LE(bytes.length, 18)
    fields.writeUInt16LE(path.length, 22)
    local.push(Buffer.from('PK\x03\x04'), fields, path, packed)
    const position = Buffer.alloc(14)
    position.writeUInt32LE(offset, 10)
    central.push(Buffer.from('PK\x01\x02\x14\x00'), fields, position, path)
    offset += 30 + path.length + packed.length
  }
  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.write('PK\x05\x06')
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...local, directory, end])
}

test('A tar.bz2 archive is extracted without external programs', () =>
  inFolder(async ({ dest, save }) => {
    const long = join('pack', 'nested', 'long-directory-name-'.repeat(6), 'tokens.txt')
    const files = await extractTarBz2(save(Buffer.from(PACK, 'base64')), dest)
    assert.deepEqual(
      files.sort(),
      [long, join('pack', 'empty.txt'), join('pack', 'runs.txt'), join('pack', 'zeros.bin')].sort(),
    )
    assert.ok(readFileSync(join(dest, 'pack', 'zeros.bin')).equals(Buffer.alloc(300000)))
    assert.equal(readFileSync(join(dest, 'pack', 'empty.txt')).length, 0)
    assert.equal(
      readFileSync(join(dest, 'pack', 'runs.txt'), 'utf8'),
      'aaaabbbbccccc' + 'd'.repeat(259) + 'e'.repeat(260) + 'abcabc',
    )
    assert.equal(readFileSync(join(dest, long), 'utf8'), '你好 tokens\n')
  }))

test('Damaged tar.bz2 archives are refused and an abort stops the extraction', () =>
  inFolder(async ({ dest, save }) => {
    const good = Buffer.from(PACK, 'base64')
    const damaged = Buffer.from(good)
    damaged[200] ^= 4
    await assert.rejects(extractTarBz2(save(damaged), join(dest, '1')))
    await assert.rejects(extractTarBz2(save(good.subarray(0, 300)), join(dest, '2')), /Truncated/)
    await assert.rejects(extractTarBz2(save('not an archive'), join(dest, '3')), /Not a bzip2 file/)
    await assert.rejects(extractTarBz2(save(''), join(dest, '4')), /Empty bzip2 file/)
    await assert.rejects(extractTarBz2(save(good), join(dest, '5'), { signal: AbortSignal.abort() }), {
      name: 'AbortError',
    })
  }))

test('Archive entries cannot leave the destination', () =>
  inFolder(async ({ root, dest, save }) => {
    await assert.rejects(extractTarBz2(save(Buffer.from(ESCAPE, 'base64')), dest), /Unsafe path/)
    await assert.rejects(extractTarBz2(save(Buffer.from(LINK, 'base64')), dest), /Unsupported tar entry type/)
    const data = zip([{ name: 'pack/../../evil.txt', data: 'evil' }])
    await assert.rejects(extractZip(save(data), dest, { size: data.length }), /Unsafe path/)
    assert.equal(existsSync(join(root, 'a', 'evil.txt')), false)

    for (const name of ['', '/', '/etc/passwd', '..', 'a/../b', 'a//b', 'C:/x', 'a\\..\\b', 'a:stream', 'a\0b'])
      assert.throws(() => safeEntryPath(name), /Unsafe path/, JSON.stringify(name))
    assert.equal(safeEntryPath('./a/./b/'), join('a', 'b'))
    assert.equal(safeEntryPath('./'), '')
  }))

test('A ZIP archive is extracted and its checksums are verified', () =>
  inFolder(async ({ dest, save }) => {
    const text = 'compressed '.repeat(5000)
    const data = zip([
      { name: 'dir/', method: 0 },
      { name: 'dir/packed.txt', data: text },
      { name: 'stored.txt', data: 'stored', method: 0 },
      { name: 'empty.txt', method: 0 },
    ])
    const files = await extractZip(save(data), dest, { size: data.length })
    assert.deepEqual(files, [join('dir', 'packed.txt'), 'stored.txt', 'empty.txt'])
    assert.equal(readFileSync(join(dest, 'dir', 'packed.txt'), 'utf8'), text)
    assert.equal(readFileSync(join(dest, 'stored.txt'), 'utf8'), 'stored')
    assert.equal(readFileSync(join(dest, 'empty.txt')).length, 0)

    for (const [entry, error] of [
      [{ name: 'bad.txt', data: 'x', crc: 1 }, /checksum mismatch/],
      [{ name: 'locked.txt', data: 'x', flags: 1 }, /Unsupported ZIP entry/],
      [{ name: 'other.txt', data: 'x', method: 12 }, /Unsupported ZIP entry/],
    ]) {
      const bad = zip([entry])
      await assert.rejects(extractZip(save(bad), dest, { size: bad.length }), error)
    }
    const cut = data.subarray(0, data.length - 30)
    await assert.rejects(extractZip(save(cut), dest, { size: cut.length }), /Not a ZIP archive/)
  }))
