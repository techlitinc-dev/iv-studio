import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const now = () => new Date().toISOString()
const copy = (value) => JSON.parse(JSON.stringify(value))

export class BlenderMcp {
  constructor({ dataDir, blender, films, onChange = () => {} }) {
    this.dir = path.join(dataDir, 'blender', 'mcp-operations')
    this.blender = blender
    this.films = films
    this.onChange = onChange
    this.active = new Map()
    this.operations = new Map()
    fs.mkdirSync(this.dir, { recursive: true })
    for (const file of fs.readdirSync(this.dir).filter((f) => f.endsWith('.json'))) {
      try {
        const operation = JSON.parse(fs.readFileSync(path.join(this.dir, file), 'utf8'))
        if (['running', 'cancelling'].includes(operation.status)) {
          operation.status = 'paused'
          operation.error = 'IV Studio stopped before this build completed. Resume it when ready.'
          for (const scene of operation.scenes) if (['building', 'rendering', 'importing'].includes(scene.status)) scene.status = 'paused'
          this.write(operation)
        }
        this.operations.set(operation.id, operation)
      } catch {}
    }
  }

  file(id) {
    return path.join(this.dir, `${id}.json`)
  }

  lock(id) {
    const file = path.join(this.dir, 'build.lock')
    try {
      fs.writeFileSync(file, JSON.stringify({ id, pid: process.pid, at: now() }), { flag: 'wx' })
    } catch {
      try {
        const owner = JSON.parse(fs.readFileSync(file, 'utf8'))
        process.kill(owner.pid, 0)
        throw new Error(`Blender MCP build ${owner.id} is already running in another process.`)
      } catch (error) {
        if (/already running/.test(error.message)) throw error
        fs.rmSync(file, { force: true })
        fs.writeFileSync(file, JSON.stringify({ id, pid: process.pid, at: now() }), { flag: 'wx' })
      }
    }
  }

  unlock(id) {
    const file = path.join(this.dir, 'build.lock')
    try {
      if (JSON.parse(fs.readFileSync(file, 'utf8')).id === id) fs.rmSync(file, { force: true })
    } catch {}
  }

  write(operation) {
    operation.updatedAt = now()
    operation.completed = operation.scenes.filter((s) => ['ready', 'attached'].includes(s.status)).length
    operation.failed = operation.scenes.filter((s) => s.status === 'error').length
    const tmp = `${this.file(operation.id)}.${randomUUID()}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(operation, null, 1))
    fs.renameSync(tmp, this.file(operation.id))
    this.operations.set(operation.id, operation)
    this.onChange(copy(operation))
    return operation
  }

  get(id) {
    const operation = this.operations.get(id)
    if (!operation) throw new Error(`No Blender MCP operation ${id}.`)
    return copy(operation)
  }

  list({ limit = 50 } = {}) {
    return [...this.operations.values()].sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt))).slice(0, Math.max(1, Math.min(200, limit))).map(copy)
  }

  start(filmId, { sceneIds = null, shotIds = null, takes = false, render = false, includeStoryboard = true } = {}) {
    if (this.active.size) throw new Error('A Blender MCP build is already running. Wait for it or cancel it first.')
    const film = this.films().get(filmId)
    const pickedShots = shotIds?.length ? new Set(shotIds) : null
    const scenes = film.scenes
      .filter((sc) => (!sceneIds?.length || sceneIds.includes(sc.id)) && (!pickedShots || sc.shots.some((sh) => pickedShots.has(sh.id))))
      .map((sc) => ({ id: sc.id, number: film.scenes.indexOf(sc) + 1, heading: sc.heading || `Scene ${film.scenes.indexOf(sc) + 1}`, status: 'pending', progress: null, dir: null, blendFiles: [], renders: [], attached: [], warnings: [], error: null }))
    if (!scenes.length) throw new Error('Pick at least one scene or shot to build.')
    const operation = {
      id: `blender_${randomUUID().slice(0, 8)}`,
      filmId,
      filmName: film.name,
      status: 'running',
      current: null,
      createdAt: now(),
      updatedAt: now(),
      completed: 0,
      failed: 0,
      total: scenes.length,
      takes: !!takes,
      render: !!render,
      includeStoryboard: !!includeStoryboard,
      shotIds: pickedShots ? [...pickedShots] : null,
      scenes,
      error: null
    }
    this.lock(operation.id)
    try {
      this.write(operation)
      this.active.set(operation.id, { cancel: false })
      queueMicrotask(() => this.run(operation.id))
      return copy(operation)
    } catch (error) {
      this.unlock(operation.id)
      throw error
    }
  }

  async run(id) {
    const run = this.active.get(id)
    const operation = this.operations.get(id)
    if (!run || !operation) return
    try {
      for (const scene of operation.scenes) {
        if (run.cancel || !['pending', 'paused'].includes(scene.status)) continue
        try {
          operation.current = scene.id
          scene.status = 'building'
          scene.error = null
          this.write(operation)
          const progress = (p) => {
            scene.progress = p
            this.write(operation)
          }
          const exported = await this.blender.exportBlend(operation.filmId, { scenes: [scene.id], shots: operation.shotIds, takes: operation.takes, storyboard: operation.includeStoryboard, onProgress: progress })
          scene.dir = exported.dir
          scene.blendFiles = exported.blends || []
          scene.progress = null
          if (run.cancel) break
          if (!operation.render) {
            scene.status = 'ready'
            this.write(operation)
            continue
          }
          scene.status = 'rendering'
          this.write(operation)
          const built = await this.blender.build(scene.dir, { onProgress: progress })
          scene.renders = (built.added || []).filter((r) => r.bundle === scene.dir)
          scene.status = 'importing'
          this.write(operation)
          const attached = this.blender.attachGuidance(operation.filmId, scene.dir)
          scene.attached = attached.attached || []
          scene.warnings = attached.missed || []
          scene.status = 'attached'
          this.write(operation)
        } catch (error) {
          scene.status = 'error'
          scene.error = error.message
          scene.progress = null
          this.write(operation)
        }
      }
      operation.current = null
      operation.status = run.cancel ? 'cancelled' : operation.failed ? 'completed_with_errors' : 'completed'
      this.write(operation)
    } catch (error) {
      operation.current = null
      operation.status = 'error'
      operation.error = error.message
      this.write(operation)
    } finally {
      this.active.delete(id)
      this.unlock(id)
    }
  }

  cancel(id) {
    const run = this.active.get(id)
    if (!run) return false
    run.cancel = true
    const operation = this.operations.get(id)
    operation.status = 'cancelling'
    for (const scene of operation.scenes) if (['building', 'rendering', 'importing'].includes(scene.status)) scene.status = 'cancelled'
    this.write(operation)
    this.blender.cancelBuild?.()
    return true
  }

  resume(id, { sceneIds = null } = {}) {
    if (this.active.size) throw new Error('A Blender MCP build is already running. Wait for it or cancel it first.')
    const operation = this.get(id)
    const todo = operation.scenes.filter((s) => ['pending', 'error', 'paused', 'cancelled'].includes(s.status) && (!sceneIds?.length || sceneIds.includes(s.id)))
    if (!todo.length) throw new Error('No failed or paused scenes need rebuilding.')
    operation.status = 'running'
    operation.error = null
    for (const scene of todo) {
      scene.status = 'pending'
      scene.error = null
      scene.progress = null
    }
    this.lock(id)
    try {
      this.write(operation)
      this.active.set(id, { cancel: false })
      queueMicrotask(() => this.run(id))
      return copy(operation)
    } catch (error) {
      this.unlock(id)
      throw error
    }
  }

  importRenders(id) {
    const operation = this.get(id)
    this.blender.sync()
    const attached = []
    const missed = []
    for (const scene of operation.scenes.filter((s) => s.dir)) {
      const result = this.blender.attachGuidance(operation.filmId, scene.dir)
      scene.renders = this.blender.runs().filter((r) => r.bundle === scene.dir)
      scene.attached = result.attached || []
      scene.warnings = result.missed || []
      if (scene.status !== 'error') scene.status = 'attached'
      attached.push(...scene.attached)
      missed.push(...scene.warnings)
      this.write(operation)
    }
    return { attached, missed }
  }
}
