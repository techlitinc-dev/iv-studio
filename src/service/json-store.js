import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'

const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms)

export function writeConflict(kind, id, expected, actual) {
  const error = new Error(`This ${kind} changed from revision ${expected} to ${actual}. Review the latest version before saving again.`)
  error.code = 'IV_WRITE_CONFLICT'
  error.expectedRevision = expected
  error.actualRevision = actual
  return error
}

function lock(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const name = `${file}.lock`
  const started = Date.now()
  for (;;) {
    try {
      const fd = fs.openSync(name, 'wx')
      fs.writeFileSync(fd, String(process.pid))
      fs.closeSync(fd)
      return () => fs.rmSync(name, { force: true })
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      try {
        if (Date.now() - fs.statSync(name).mtimeMs > 30000) {
          fs.rmSync(name, { force: true })
          continue
        }
      } catch (statError) {
        if (statError.code === 'ENOENT') continue
        throw statError
      }
      if (Date.now() - started > 35000) throw new Error(`Timed out waiting to save ${path.basename(file)}.`)
      sleep(5)
    }
  }
}

export function commitJson(file, value, { touch = true, expectedRevision = null, revisioned = true } = {}) {
  const release = lock(file)
  const tmp = `${file}.${process.pid}.${randomUUID()}.tmp`
  try {
    const exists = fs.existsSync(file)
    const current = exists ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
    const actual = revisioned && exists ? Number(current?.revision) || 1 : null
    const expected = revisioned && exists ? expectedRevision ?? (Number(value.revision) || 1) : null
    if (revisioned && exists && Number(expected) !== actual) throw writeConflict(path.basename(path.dirname(file)), value.id || path.basename(file, '.json'), expected, actual)
    const next = { ...value }
    if (revisioned) next.revision = touch ? Math.max(actual || 0, Number(value.revision) || 0) + 1 : Math.max(actual || 0, Number(value.revision) || 0) || 1
    fs.writeFileSync(tmp, JSON.stringify(next, null, 2))
    fs.renameSync(tmp, file)
    Object.assign(value, next)
    return value
  } finally {
    fs.rmSync(tmp, { force: true })
    release()
  }
}
