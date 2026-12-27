// Write a folder to a ZIP archive without system tools.
import { closeSync, openSync, readdirSync, readFileSync, writeSync } from 'node:fs'
import { join } from 'node:path'
import { crc32, deflateRawSync } from 'node:zlib'

const UTF8 = 0x0800
const DOS_DATE = 0x0021 // 1980-01-01, so equal input gives an equal archive

function* walk(folder, prefix) {
  const entries = readdirSync(folder, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))
  for (const entry of entries) {
    const path = join(folder, entry.name)
    const name = prefix + entry.name
    if (entry.isDirectory()) yield* walk(path, name + '/')
    else if (entry.isFile()) yield { path, name }
    else throw Error('Unexpected ZIP entry: ' + path)
  }
}

// Files appear in the archive under `stem/`. Empty folders are left out.
export function writeZip(folder, file, stem) {
  const fd = openSync(file, 'wx')
  const central = []
  let offset = 0
  let count = 0
  const put = (buffer) => {
    for (let done = 0; done < buffer.length; ) done += writeSync(fd, buffer, done)
    offset += buffer.length
  }
  try {
    for (const { path, name } of walk(folder, stem + '/')) {
      const data = readFileSync(path)
      const packed = deflateRawSync(data, { level: 9 })
      const stored = packed.length >= data.length
      const body = stored ? data : packed
      const encoded = Buffer.from(name)
      // Fields shared by the local and central headers.
      const common = Buffer.alloc(26)
      common.writeUInt16LE(20, 0)
      common.writeUInt16LE(UTF8, 2)
      common.writeUInt16LE(stored ? 0 : 8, 4)
      common.writeUInt16LE(DOS_DATE, 8)
      common.writeUInt32LE(crc32(data), 10)
      common.writeUInt32LE(body.length, 14)
      common.writeUInt32LE(data.length, 18)
      common.writeUInt16LE(encoded.length, 22)
      const tail = Buffer.alloc(14)
      tail.writeUInt32LE(offset, 10)
      central.push(Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), common, tail, encoded)
      put(Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), common, encoded]))
      put(body)
      count++
    }
    const directory = Buffer.concat(central)
    if (count > 0xfffe || offset + directory.length > 0xfffffffe) throw Error('Too much data for a ZIP archive')
    const end = Buffer.alloc(22)
    end.writeUInt32LE(0x06054b50, 0)
    end.writeUInt16LE(count, 8)
    end.writeUInt16LE(count, 10)
    end.writeUInt32LE(directory.length, 12)
    end.writeUInt32LE(offset, 16)
    put(directory)
    put(end)
    return count
  } finally {
    closeSync(fd)
  }
}
