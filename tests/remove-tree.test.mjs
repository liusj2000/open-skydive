import assert from 'node:assert/strict'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { removeTree } from '../desktop/remove-tree.mjs'
import { tryLink } from './symlink.mjs'

test('removeTree removes links without touching what they point to', () => {
  const base = mkdtempSync(join(tmpdir(), 'skydive-remove-'))
  const kept = join(base, 'kept')
  mkdirSync(join(kept, 'sub'), { recursive: true })
  writeFileSync(join(kept, 'sub', 'data.txt'), 'data')

  const tree = join(base, 'tree')
  mkdirSync(join(tree, 'a', 'b'), { recursive: true })
  writeFileSync(join(tree, 'a', 'b', 'file'), 'x')
  writeFileSync(join(tree, 'a', 'read-only'), 'x')
  chmodSync(join(tree, 'a', 'read-only'), 0o444)
  assert.ok(tryLink(kept, join(tree, 'a', 'link')))
  removeTree(tree)
  assert.equal(existsSync(tree), false)

  const link = join(base, 'link')
  assert.ok(tryLink(kept, link))
  removeTree(link)
  assert.equal(existsSync(link), false)
  assert.equal(readFileSync(join(kept, 'sub', 'data.txt'), 'utf8'), 'data')

  removeTree(join(base, 'missing'))
  removeTree(kept)
  rmdirSync(base)
})
