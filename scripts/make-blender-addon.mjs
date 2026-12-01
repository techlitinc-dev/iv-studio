// Builds the Blender add-on zip: dist/techlit-studio-blender-<version>.zip with
// the iv_studio package at its root, ready for Blender's "Install from Disk".
// Store-only zip (no compression), so no dependencies — zlib.crc32 needs Node 22.2+.
import fs from 'node:fs'
import path from 'node:path'
import zlib from 'node:zlib'

const root = path.resolve(import.meta.dirname, '..')
const pkgDir = path.join(root, 'blender', 'iv_studio')
const version = JSON.parse(fs.readFileSync(path.join(pkgDir, '..', '..', 'package.json'), 'utf8')).version
const out = path.join(root, 'dist', `techlit-studio-blender-${version}.zip`)

if (typeof zlib.crc32 !== 'function') {
  console.error('This script needs Node 22.2 or newer (zlib.crc32).')
  process.exit(1)
}

const files = []
;(function walk(dir) {
  for (const name of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, name)
    if (name === '__pycache__' || name.endsWith('.pyc')) continue
    if (fs.statSync(full).isDirectory()) walk(full)
    else files.push(full)
  }
})(pkgDir)

const chunks = []
const central = []
let offset = 0
const dosDate = ((new Date().getFullYear() - 1980) << 9) | ((new Date().getMonth() + 1) << 5) | new Date().getDate()
const dosTime = (new Date().getHours() << 11) | (new Date().getMinutes() << 5)

for (const full of files) {
  const name = path.relative(path.join(root, 'blender'), full).split(path.sep).join('/')
  let data = fs.readFileSync(full)
  // the add-on's bl_info version follows the app's, so the zip and the add-on agree
  if (name.endsWith('__init__.py')) {
    const [major, minor, patch] = version.split('.').map((x) => parseInt(x, 10) || 0)
    data = Buffer.from(data.toString('utf8').replace(/"version": \(\d+, \d+, \d+\)/, `"version": (${major}, ${minor}, ${patch})`), 'utf8')
  }
  const crc = zlib.crc32(data)
  const nameBuf = Buffer.from(name, 'utf8')
  const local = Buffer.alloc(30)
  local.writeUInt32LE(0x04034b50, 0)
  local.writeUInt16LE(20, 4)
  local.writeUInt16LE(0x0800, 6) // UTF-8 names
  local.writeUInt16LE(0, 8) // stored
  local.writeUInt16LE(dosTime, 10)
  local.writeUInt16LE(dosDate, 12)
  local.writeUInt32LE(crc, 14)
  local.writeUInt32LE(data.length, 18)
  local.writeUInt32LE(data.length, 22)
  local.writeUInt16LE(nameBuf.length, 26)
  local.writeUInt16LE(0, 28)
  chunks.push(local, nameBuf, data)

  const entry = Buffer.alloc(46)
  entry.writeUInt32LE(0x02014b50, 0)
  entry.writeUInt16LE(20, 4)
  entry.writeUInt16LE(20, 6)
  entry.writeUInt16LE(0x0800, 8)
  entry.writeUInt16LE(0, 10)
  entry.writeUInt16LE(dosTime, 12)
  entry.writeUInt16LE(dosDate, 14)
  entry.writeUInt32LE(crc, 16)
  entry.writeUInt32LE(data.length, 20)
  entry.writeUInt32LE(data.length, 24)
  entry.writeUInt16LE(nameBuf.length, 28)
  entry.writeUInt32LE(offset, 42)
  central.push(Buffer.concat([entry, nameBuf]))
  offset += 30 + nameBuf.length + data.length
}

const centralStart = offset
const centralBuf = Buffer.concat(central)
const end = Buffer.alloc(22)
end.writeUInt32LE(0x06054b50, 0)
end.writeUInt16LE(files.length, 8)
end.writeUInt16LE(files.length, 10)
end.writeUInt32LE(centralBuf.length, 12)
end.writeUInt32LE(centralStart, 16)

fs.mkdirSync(path.dirname(out), { recursive: true })
fs.writeFileSync(out, Buffer.concat([...chunks, centralBuf, end]))
console.log(`${path.relative(root, out)} — ${files.length} files, ${(fs.statSync(out).size / 1024).toFixed(0)} KB`)

// the simple link add-on (just Import and Export) ships as a single .py — Blender installs those directly.
// The filename must be a valid Python module name (underscores only): Blender imports it by name.
const link = path.join(root, 'blender', 'link', 'iv_studio_link.py')
const linkOut = path.join(root, 'dist', 'iv_studio_link.py')
fs.copyFileSync(link, linkOut)
console.log(`${path.relative(root, linkOut)} — the simple link add-on (single file)`)
