// Archive reading without external programs. Windows ships tar.exe only since
// Windows 10 1803; earlier versions have nothing that reads .tar.bz2 or .zip
// from a command line. Callers verify the archive checksum first.
import { closeSync, createWriteStream, mkdirSync, openSync, readSync, writeSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { crc32, createInflateRaw } from 'node:zlib'

const pause = () => new Promise((done) => setImmediate(done))

export function safeEntryPath(name) {
  const parts = String(name).split('/')
  if (parts.at(-1) === '') parts.pop() // Directories end in a slash.
  if (
    !parts.length ||
    // Backslash and colon would let an entry leave the directory on Windows.
    /[\\:\0]/.test(name) ||
    parts.some((part) => part === '' || part === '..')
  )
    throw Error('Unsafe path in archive: ' + JSON.stringify(name))
  const kept = parts.filter((part) => part !== '.')
  return kept.length ? join(...kept) : ''
}

const crcTable = new Uint32Array(256)
for (let i = 0; i < 256; i++) {
  let c = i << 24
  for (let k = 0; k < 8; k++) c = c & 0x80000000 ? (c << 1) ^ 0x04c11db7 : c << 1
  crcTable[i] = c >>> 0
}

class Bits {
  constructor(fd) {
    this.fd = fd
    this.buffer = Buffer.allocUnsafe(1 << 16)
    this.length = this.position = 0
    this.value = this.count = 0
  }
  // False at the end of the file.
  fill() {
    if (this.position < this.length) return true
    this.length = readSync(this.fd, this.buffer, 0, this.buffer.length, null)
    this.position = 0
    return this.length > 0
  }
  // Up to 24 bits, so the 32-bit accumulator never overflows.
  peek(n) {
    while (this.count < n) {
      if (this.position === this.length && !this.fill()) throw Error('Truncated bzip2 data')
      this.value = (this.value << 8) | this.buffer[this.position++]
      this.count += 8
    }
    return this.value >>> (this.count - n)
  }
  skip(n) {
    this.count -= n
    this.value &= (1 << this.count) - 1
  }
  read(n) {
    const result = this.peek(n)
    this.skip(n)
    return result
  }
  word() {
    return ((this.read(16) << 16) | this.read(16)) >>> 0
  }
}

const FAST = 10

// Codes of up to FAST bits are looked up at once: fast[bits] is symbol * 32 + length.
function huffmanTable(lengths) {
  const counts = new Int32Array(22)
  for (const length of lengths) counts[length]++
  const fast = new Uint16Array(1 << FAST)
  const symbols = []
  let code = 0
  for (let length = 1; length <= 20; length++) {
    for (let i = 0; i < lengths.length; i++) {
      if (lengths[i] !== length) continue
      if (code >= 1 << length) throw Error('Invalid bzip2 code lengths')
      if (length <= FAST) fast.fill(i * 32 + length, code << (FAST - length), (code + 1) << (FAST - length))
      symbols.push(i)
      code++
    }
    code <<= 1
  }
  return { counts, fast, symbols: Uint16Array.from(symbols) }
}

function decodeSymbol(bits, { counts, fast, symbols }) {
  // Looking 20 bits ahead is safe: 80 bits follow the last code of every block.
  const ahead = bits.peek(20)
  const entry = fast[ahead >>> (20 - FAST)]
  if (entry) {
    bits.skip(entry & 31)
    return entry >>> 5
  }
  let first = 0
  let index = 0
  for (let length = 1; length <= 20; length++) {
    const offset = (ahead >>> (20 - length)) - first
    if (offset < counts[length]) {
      bits.skip(length)
      return symbols[index + offset]
    }
    index += counts[length]
    first = (first + counts[length]) << 1
  }
  throw Error('Invalid bzip2 Huffman code')
}

// Fills `last` with the block's bytes before the inverse transform.
function readBlock(bits, last) {
  if (bits.read(1)) throw Error('Randomised bzip2 blocks are not supported')
  const origin = bits.read(24)
  const groups = bits.read(16)
  const order = new Uint8Array(256)
  let used = 0
  for (let i = 0; i < 16; i++) {
    if (!(groups & (0x8000 >> i))) continue
    const row = bits.read(16)
    for (let j = 0; j < 16; j++) if (row & (0x8000 >> j)) order[used++] = i * 16 + j
  }
  if (!used) throw Error('Empty bzip2 alphabet')
  const tableCount = bits.read(3)
  const selectorCount = bits.read(15)
  if (tableCount < 2 || tableCount > 6 || !selectorCount) throw Error('Invalid bzip2 tables')
  const recent = Array.from({ length: tableCount }, (_, i) => i)
  const selectors = new Uint8Array(selectorCount)
  for (let i = 0; i < selectorCount; i++) {
    let j = 0
    while (bits.read(1)) if (++j >= tableCount) throw Error('Invalid bzip2 selector')
    const [table] = recent.splice(j, 1)
    recent.unshift(table)
    selectors[i] = table
  }
  const alphabet = used + 2
  const tables = recent.map(() => {
    const lengths = new Uint8Array(alphabet)
    let length = bits.read(5)
    for (let i = 0; i < alphabet; i++) {
      for (;;) {
        if (length < 1 || length > 20) throw Error('Invalid bzip2 code length')
        if (!bits.read(1)) break
        length += bits.read(1) ? -1 : 1
      }
      lengths[i] = length
    }
    return huffmanTable(lengths)
  })

  const end = alphabet - 1
  let size = 0
  let run = 0
  let weight = 1
  for (let group = 0; ; group++) {
    if (group >= selectorCount) throw Error('Missing bzip2 selector')
    const table = tables[selectors[group]]
    for (let i = 0; i < 50; i++) {
      const symbol = decodeSymbol(bits, table)
      if (symbol < 2) {
        // Runs of the most recent byte are written in bijective base 2.
        run += weight << symbol
        weight <<= 1
        if (run > last.length) throw Error('Oversized bzip2 run')
        continue
      }
      if (run) {
        if (size + run > last.length) throw Error('Oversized bzip2 block')
        last.fill(order[0], size, size + run)
        size += run
        run = 0
        weight = 1
      }
      if (symbol === end) {
        if (origin >= size) throw Error('Invalid bzip2 origin')
        return { size, origin }
      }
      if (size >= last.length) throw Error('Oversized bzip2 block')
      const position = symbol - 1
      const byte = order[position]
      for (let k = position; k > 0; k--) order[k] = order[k - 1]
      order[0] = byte
      last[size++] = byte
    }
  }
}

// Yields decompressed chunks. Each chunk is reused, so consume it before continuing.
export function* bunzip2(fd) {
  const bits = new Bits(fd)
  const out = Buffer.allocUnsafe(1 << 20)
  let streams = 0
  while (bits.fill()) {
    if (bits.read(24) !== 0x425a68) throw Error('Not a bzip2 file')
    const level = bits.read(8) - 0x30
    if (level < 1 || level > 9) throw Error('Invalid bzip2 block size')
    const last = new Uint8Array(level * 100000)
    const next = new Uint32Array(last.length)
    let total = 0
    for (;;) {
      const magic = bits.read(24) * 0x1000000 + bits.read(24)
      const expected = bits.word()
      if (magic === 0x177245385090) {
        if (expected !== total) throw Error('bzip2 checksum mismatch')
        bits.read(bits.count % 8)
        break
      }
      if (magic !== 0x314159265359) throw Error('Invalid bzip2 block')
      const { size, origin } = readBlock(bits, last)

      const starts = new Uint32Array(257)
      for (let i = 0; i < size; i++) starts[last[i] + 1]++
      for (let i = 0; i < 256; i++) starts[i + 1] += starts[i]
      for (let i = 0; i < size; i++) next[starts[last[i]]++] = i

      let crc = 0xffffffff
      let used = 0
      let repeats = 0
      let previous = -1
      let at = next[origin]
      for (let i = 0; i < size; i++) {
        const byte = last[at]
        at = next[at]
        let copies = 1
        if (repeats === 4) {
          // After four equal bytes comes a count of further copies.
          copies = byte
          repeats = 0
        } else if (byte === previous) repeats++
        else {
          previous = byte
          repeats = 1
        }
        for (; copies > 0; copies--) {
          out[used++] = previous
          crc = (crc << 8) ^ crcTable[((crc >>> 24) ^ previous) & 255]
          if (used === out.length) {
            yield out
            used = 0
          }
        }
        if (repeats === 0) previous = -1
      }
      if (used) yield out.subarray(0, used)
      crc = ~crc >>> 0
      if (crc !== expected) throw Error('bzip2 checksum mismatch')
      total = (((total << 1) | (total >>> 31)) ^ crc) >>> 0
    }
    streams++
  }
  if (!streams) throw Error('Empty bzip2 file')
}

function tarNumber(field) {
  if (field[0] & 0x80) {
    // GNU base-256 for sizes over 8 GB.
    let value = field[0] & 0x7f
    for (const byte of field.subarray(1)) value = value * 256 + byte
    return value
  }
  const text = field.toString('latin1').replace(/\0.*$/s, '').trim()
  if (!/^[0-7]*$/.test(text)) throw Error('Invalid tar header')
  return text ? parseInt(text, 8) : 0
}

const tarText = (field) => {
  const end = field.indexOf(0)
  return field.toString('utf8', 0, end < 0 ? field.length : end)
}

function paxPath(data) {
  let path
  for (let at = 0; at < data.length; ) {
    const space = data.indexOf(32, at)
    const length = Number(data.toString('latin1', at, space))
    if (space < 0 || !(length > space - at)) throw Error('Invalid pax header')
    const record = data.toString('utf8', space + 1, at + length - 1)
    if (record.startsWith('path=')) path = record.slice(5)
    at += length
  }
  return path
}

// Extracts files and directories. Links and devices are refused.
export async function extractTarBz2(archive, dest, { signal } = {}) {
  const files = []
  const input = openSync(archive, 'r')
  const header = Buffer.alloc(512)
  let headerSize = 0
  let output = null // Descriptor of the open file.
  let meta = null // Collected chunks of a long-name record.
  let remaining = 0
  let padding = 0
  let longName
  let ended = false

  const finishEntry = () => {
    if (output !== null) closeSync(output)
    output = null
    if (!meta) return
    const data = Buffer.concat(meta.chunks)
    longName = meta.type === 'L' ? tarText(data) : (paxPath(data) ?? longName)
    meta = null
  }

  const startEntry = () => {
    if (header.every((byte) => byte === 0)) {
      ended = true
      return
    }
    let sum = 0
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : header[i]
    if (sum !== tarNumber(header.subarray(148, 156))) throw Error('tar checksum mismatch')
    const type = String.fromCharCode(header[156])
    remaining = tarNumber(header.subarray(124, 136))
    padding = (512 - (remaining % 512)) % 512
    if (type === 'L' || type === 'x') {
      if (remaining > 1 << 20) throw Error('Oversized tar name record')
      meta = { type, chunks: [] }
    } else if (type !== 'g') {
      const prefix = header.toString('latin1', 257, 263) === 'ustar\0' ? tarText(header.subarray(345, 500)) : ''
      const name = longName ?? (prefix ? prefix + '/' : '') + tarText(header.subarray(0, 100))
      longName = undefined
      const path = safeEntryPath(name)
      if (type === '5') mkdirSync(join(dest, path), { recursive: true })
      else if (type === '0' || type === '\0') {
        if (!path) throw Error('Invalid tar entry')
        const file = join(dest, path)
        mkdirSync(dirname(file), { recursive: true })
        output = openSync(file, 'wx')
        files.push(path)
      } else throw Error('Unsupported tar entry type ' + JSON.stringify(type) + ': ' + name)
    }
    if (!remaining) finishEntry()
  }

  try {
    for (const chunk of bunzip2(input)) {
      signal?.throwIfAborted()
      for (let at = 0; at < chunk.length && !ended; ) {
        if (remaining) {
          const part = chunk.subarray(at, at + remaining)
          if (output !== null) for (let done = 0; done < part.length; ) done += writeSync(output, part, done)
          else if (meta) meta.chunks.push(Buffer.from(part))
          at += part.length
          remaining -= part.length
          if (!remaining) finishEntry()
        } else if (padding) {
          const skipped = Math.min(padding, chunk.length - at)
          at += skipped
          padding -= skipped
        } else {
          const copied = chunk.copy(header, headerSize, at)
          at += copied
          headerSize += copied
          if (headerSize === 512) {
            headerSize = 0
            startEntry()
          }
        }
      }
      await pause() // Keep the window responsive during a long extraction.
    }
    if (remaining || headerSize || !files.length) throw Error('Truncated tar archive')
    return files
  } finally {
    if (output !== null) closeSync(output)
    closeSync(input)
  }
}

function readAt(fd, position, length) {
  const buffer = Buffer.alloc(length)
  for (let done = 0; done < length; ) {
    const count = readSync(fd, buffer, done, length - done, position + done)
    if (!count) throw Error('Truncated ZIP archive')
    done += count
  }
  return buffer
}

// Lists a ZIP from its central directory. ZIP64 and encryption are refused.
export function readZipEntries(fd, size) {
  const tail = readAt(fd, Math.max(0, size - 65557), Math.min(size, 65557))
  const end = tail.lastIndexOf('PK\x05\x06', undefined, 'latin1')
  if (end < 0 || end + 22 > tail.length) throw Error('Not a ZIP archive')
  const count = tail.readUInt16LE(end + 10)
  const length = tail.readUInt32LE(end + 12)
  const start = tail.readUInt32LE(end + 16)
  if (count === 0xffff || start === 0xffffffff || start + length > size) throw Error('Unsupported ZIP archive')
  const directory = readAt(fd, start, length)
  const entries = []
  for (let i = 0, at = 0; i < count; i++) {
    if (at + 46 > length || directory.readUInt32LE(at) !== 0x02014b50) throw Error('Invalid ZIP directory')
    const nameLength = directory.readUInt16LE(at + 28)
    entries.push({
      name: directory.toString('utf8', at + 46, at + 46 + nameLength),
      flags: directory.readUInt16LE(at + 8),
      method: directory.readUInt16LE(at + 10),
      crc: directory.readUInt32LE(at + 16),
      compressed: directory.readUInt32LE(at + 20),
      size: directory.readUInt32LE(at + 24),
      offset: directory.readUInt32LE(at + 42),
    })
    at += 46 + nameLength + directory.readUInt16LE(at + 30) + directory.readUInt16LE(at + 32)
  }
  return entries
}

export async function extractZip(archive, dest, { size, signal } = {}) {
  const fd = openSync(archive, 'r')
  const files = []
  try {
    for (const entry of readZipEntries(fd, size)) {
      signal?.throwIfAborted()
      const path = safeEntryPath(entry.name)
      if (entry.name.endsWith('/')) {
        mkdirSync(join(dest, path), { recursive: true })
        continue
      }
      if (!path || entry.flags & 1 || ![0, 8].includes(entry.method)) throw Error('Unsupported ZIP entry: ' + entry.name)
      const local = readAt(fd, entry.offset, 30)
      if (local.readUInt32LE(0) !== 0x04034b50) throw Error('Invalid ZIP entry: ' + entry.name)
      const start = entry.offset + 30 + local.readUInt16LE(26) + local.readUInt16LE(28)
      const source = function* () {
        for (let at = 0; at < entry.compressed; at += 1 << 18)
          yield readAt(fd, start + at, Math.min(1 << 18, entry.compressed - at))
      }
      let crc = 0
      let written = 0
      const check = async function* (chunks) {
        for await (const chunk of chunks) {
          crc = crc32(chunk, crc)
          written += chunk.length
          if (written > entry.size) throw Error('Oversized ZIP entry: ' + entry.name)
          yield chunk
        }
      }
      const file = join(dest, path)
      mkdirSync(dirname(file), { recursive: true })
      await pipeline(
        [
          Readable.from(source()),
          entry.method === 8 && createInflateRaw(),
          check,
          createWriteStream(file, { flags: 'wx' }),
        ].filter(Boolean),
        { signal },
      )
      if (written !== entry.size || crc !== entry.crc) throw Error('ZIP checksum mismatch: ' + entry.name)
      files.push(path)
    }
    return files
  } finally {
    closeSync(fd)
  }
}
