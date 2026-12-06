import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { BlenderDesigns } from './blenderDesign.js'

const now = () => new Date().toISOString()
const copy = (value) => JSON.parse(JSON.stringify(value))
const hashFile = (file) => createHash('sha256').update(fs.readFileSync(file)).digest('hex')
const escapeHtml = (value) => String(value ?? '').replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char])

export class BlenderMcp {
  constructor({ dataDir, blender, films, onChange = () => {}, designer = null, designerReady = null, onPower = () => {} }) {
    this.dir = path.join(dataDir, 'blender', 'mcp-operations')
    this.reportsDir = path.join(dataDir, 'blender', 'mcp-reports')
    this.notesDir = path.join(dataDir, 'blender', 'production-notes')
    this.blender = blender
    this.films = films
    this.onChange = onChange
    this.designer = designer
    this.designerReady = designerReady
    this.onPower = onPower
    this.active = new Map()
    this.operations = new Map()
    fs.mkdirSync(this.dir, { recursive: true })
    fs.mkdirSync(this.reportsDir, { recursive: true })
    fs.mkdirSync(this.notesDir, { recursive: true })
    this.designs = new BlenderDesigns({ dataDir, films })
    for (const file of fs.readdirSync(this.dir).filter((f) => f.endsWith('.json'))) {
      try {
        const operation = JSON.parse(fs.readFileSync(path.join(this.dir, file), 'utf8'))
        if (['running', 'cancelling'].includes(operation.status)) {
          operation.status = 'paused'
          operation.error = 'IV Studio stopped before this build completed. Resume it when ready.'
          for (const scene of operation.scenes) if (['designing', 'building', 'validating', 'rendering', 'importing'].includes(scene.status)) scene.status = 'paused'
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

  reloadOperations() {
    for (const file of fs.readdirSync(this.dir).filter((name) => name.endsWith('.json'))) {
      const full = path.join(this.dir, file)
      try {
        const id = path.basename(file, '.json')
        const known = this.operations.get(id)
        if (known && fs.statSync(full).mtimeMs <= Date.parse(known.updatedAt)) continue
        const operation = JSON.parse(fs.readFileSync(full, 'utf8'))
        if (!this.active.has(id)) this.operations.set(id, operation)
      } catch {}
    }
  }

  get(id) {
    try {
      if (!this.active.has(id)) {
        const operation = JSON.parse(fs.readFileSync(this.file(id), 'utf8'))
        this.operations.set(id, operation)
      }
    } catch {}
    const operation = this.operations.get(id)
    if (!operation) throw new Error(`No Blender MCP operation ${id}.`)
    return copy(operation)
  }

  read(id, { offset = 0, limit = 50, query = '', status = '' } = {}) {
    const operation = this.get(id)
    const needle = String(query).toLowerCase()
    const scenes = operation.scenes.filter((scene) => (!status || scene.status === status) && (!needle || `${scene.number} ${scene.heading} ${scene.id}`.toLowerCase().includes(needle)))
    return { ...operation, scenes: scenes.slice(Math.max(0, offset), Math.max(0, offset) + Math.max(1, Math.min(200, limit))), sceneTotal: scenes.length, sceneOffset: Math.max(0, offset) }
  }

  list({ limit = 50, offset = 0, query = '', status = '' } = {}) {
    this.reloadOperations()
    const needle = String(query).toLowerCase()
    return [...this.operations.values()]
      .filter((operation) => (!status || operation.status === status) && (!needle || `${operation.filmName} ${operation.id}`.toLowerCase().includes(needle)))
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(Math.max(0, offset), Math.max(0, offset) + Math.max(1, Math.min(200, limit)))
      .map(copy)
  }

  // Deletes the operation's record and report. The exported .blends and renders stay on disk: attached
  // guidance videos keep working, and the scene folders can still be opened or rendered by hand.
  remove(id) {
    if (this.active.has(id)) throw new Error('Cancel the build before deleting its record.')
    this.get(id)
    this.operations.delete(id)
    fs.rmSync(this.file(id), { force: true })
    fs.rmSync(path.join(this.reportsDir, id), { recursive: true, force: true })
    return this.list()
  }

  start(filmId, { sceneIds = null, shotIds = null, takes = false, render = false, includeStoryboard = true, mode = 'template-designed', overnight = false, designs = null } = {}) {
    if (this.active.size) throw new Error('A Blender MCP build is already running. Wait for it or cancel it first.')
    if (mode === 'agent-designed' && !(this.designerReady ? this.designerReady() : this.designer)) throw new Error('Agent-designed mode needs Hermes. Install it in Settings → Agents, or use template-designed mode.')
    this.reloadOperations()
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
      mode,
      overnight: !!overnight,
      sceneIds: scenes.map((scene) => scene.id),
      shotIds: pickedShots ? [...pickedShots] : null,
      suppliedDesigns: designs ? copy(designs) : null,
      scenes,
      error: null,
      report: null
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

  revisionFor(filmId, sceneId) {
    const previous = [...this.operations.values()]
      .flatMap((operation) => operation.scenes.filter((scene) => operation.filmId === filmId && scene.id === sceneId && scene.blendFiles?.length && fs.existsSync(scene.blendFiles[0])).map((scene) => ({ ...scene, operationAt: operation.updatedAt })))
      .sort((a, b) => String(b.operationAt).localeCompare(String(a.operationAt)))[0]
    if (!previous) return { previzRevision: 1 }
    const file = previous.blendFiles[0]
    const currentHash = hashFile(file)
    const previousHash = previous.blendHashes?.[file] || null
    const lastRevision = Number(/_v(\d+)\.blend$/i.exec(file)?.[1] || previous.validation?.working?.revision || 1)
    return {
      previzRevision: lastRevision + 1,
      previousBlend: file,
      previousSha256: currentHash,
      previousUserEdited: !!previousHash && previousHash !== currentHash
    }
  }

  productionNotes(filmId) {
    try {
      return JSON.parse(fs.readFileSync(path.join(this.notesDir, `${createHash('sha1').update(filmId).digest('hex')}.json`), 'utf8')).content
    } catch {
      return null
    }
  }

  writeProductionNotes(filmId, content) {
    this.films().get(filmId)
    const file = path.join(this.notesDir, `${createHash('sha1').update(filmId).digest('hex')}.json`)
    fs.writeFileSync(file, JSON.stringify({ filmId, content: String(content), updatedAt: now() }, null, 1))
    return { filmId, name: 'PRODUCTION_NOTES', content: String(content) }
  }

  async inspectRecord(operation, scene) {
    const inspection = await this.blender.inspectBlend(scene.blendFiles[0])
    const warnings = []
    if (inspection.working.sceneId && inspection.working.sceneId !== scene.id) warnings.push(`Expected scene ${scene.id}, found ${inspection.working.sceneId}.`)
    if (inspection.working.frameStart !== 1) warnings.push(`Working timeline starts at frame ${inspection.working.frameStart}, not frame 1.`)
    if (!inspection.working.cameras.length) warnings.push('No shot cameras were created.')
    if (!inspection.working.sceneBrief) warnings.push('SCENE_BRIEF is missing.')
    const design = this.designs.find(operation.filmId, scene.id)
    if (design) {
      const expectedPeople = (design.placeholders || []).length
      if (inspection.working.people.length !== expectedPeople) warnings.push(`Expected ${expectedPeople} placeholders from the design, found ${inspection.working.people.length}.`)
      const actualNames = new Set((inspection.working.objects || []).map((object) => object.name))
      for (const use of design.assetUses || []) {
        const asset = this.designs.asset(use.assetId)
        if (!asset) {
          warnings.push(`Continuity asset ${use.assetId} is missing from the asset library.`)
          continue
        }
        for (const key of ['objects', 'curves', 'terrains']) {
          for (const item of asset[key] || []) {
            const name = `${use.prefix || ''}${item.name}`
            if (!actualNames.has(name)) warnings.push(`Continuity asset “${asset.name}” is missing ${name}; restore the shared set or confirm the change.`)
          }
        }
        for (const item of asset.placeholders || []) {
          const name = `P_${use.prefix || ''}${item.name}`
          if (!actualNames.has(name)) warnings.push(`Continuity asset “${asset.name}” is missing placeholder ${name}.`)
        }
      }
    }
    for (const camera of inspection.working.cameras) {
      if (camera.frameStart > 0 && !inspection.working.markers.some((marker) => marker.frame === camera.frameStart && marker.camera === camera.name)) warnings.push(`${camera.name} has no camera marker at its beat start, frame ${camera.frameStart}.`)
    }
    for (const reference of inspection.references) {
      if (reference.frameStart !== 1) warnings.push(`Reference ${reference.name} starts at frame ${reference.frameStart}, not frame 1.`)
      if (reference.frameEnd > inspection.working.frameEnd) warnings.push(`Reference ${reference.name} ends at frame ${reference.frameEnd}, beyond the working scene's frame ${inspection.working.frameEnd}.`)
    }
    scene.validation = inspection
    scene.proof = inspection.proof
    scene.proofs = inspection.proofs || (inspection.proof ? [inspection.proof] : [])
    scene.warnings = warnings
    scene.validationAt = now()
    return { sceneId: scene.id, file: scene.blendFiles[0], proof: inspection.proof, proofs: scene.proofs, warnings, validation: inspection }
  }

  async run(id) {
    const run = this.active.get(id)
    const operation = this.operations.get(id)
    if (!run || !operation) return
    this.onPower(true, id)
    try {
      for (const scene of operation.scenes) {
        if (run.cancel || !['pending', 'paused'].includes(scene.status)) continue
        try {
          operation.current = scene.id
          scene.error = null
          if (operation.mode === 'agent-designed') {
            scene.status = 'designing'
            this.write(operation)
            if (!this.designer) throw new Error('Agent-designed mode needs Hermes. Install it in Settings → Agents, or use template-designed mode.')
            await this.designer({ filmId: operation.filmId, sceneId: scene.id, operationId: id, previousError: scene.previousError, validationWarnings: scene.warnings || [] })
            if (!this.designs.find(operation.filmId, scene.id)) throw new Error('The agent finished without creating a scene design.')
          }
          scene.status = 'building'
          this.write(operation)
          const progress = (p) => {
            scene.progress = p
            this.write(operation)
          }
          const storedDesign = this.designs.find(operation.filmId, scene.id)
          const design = operation.suppliedDesigns?.[scene.id] || storedDesign
          const designs = design ? { [scene.id]: design } : null
          scene.designId = design?.id || null
          const revisions = { [scene.id]: this.revisionFor(operation.filmId, scene.id) }
          const exported = await this.blender.exportBlend(operation.filmId, { scenes: [scene.id], shots: operation.shotIds, takes: operation.takes, storyboard: operation.includeStoryboard, designs, revisions, productionNotes: this.productionNotes(operation.filmId), onProgress: progress })
          scene.dir = exported.dir
          scene.blendFiles = exported.blends || []
          scene.blendHashes = Object.fromEntries(scene.blendFiles.filter((file) => fs.existsSync(file)).map((file) => [file, hashFile(file)]))
          scene.progress = null
          if (run.cancel) break
          if (this.blender.inspectBlend) {
            scene.status = 'validating'
            this.write(operation)
            await this.inspectRecord(operation, scene)
          }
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
          scene.warnings = [...(scene.warnings || []), ...(attached.missed || [])]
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
      operation.report = this.writeReport(operation)
      this.write(operation)
    } catch (error) {
      operation.current = null
      operation.status = 'error'
      operation.error = error.message
      operation.report = this.writeReport(operation)
      this.write(operation)
    } finally {
      this.active.delete(id)
      this.unlock(id)
      this.onPower(false, id)
    }
  }

  writeReport(operation) {
    const dir = path.join(this.reportsDir, operation.id)
    fs.mkdirSync(dir, { recursive: true })
    const htmlPath = path.join(dir, 'index.html')
    const mdPath = path.join(dir, 'report.md')
    const rows = operation.scenes.map((scene) => `| ${scene.number} | ${String(scene.heading).replaceAll('|', '\\|')} | ${scene.status} | ${scene.blendFiles?.[0] || ''} | ${scene.error || (scene.warnings || []).join('; ')} |`).join('\n')
    const markdown = [`# Blender previz report — ${operation.filmName}`, '', `Operation: ${operation.id}`, `Mode: ${operation.mode}; ${operation.completed}/${operation.total} ready; ${operation.failed} failed.`, '', '| Scene | Heading | Status | Blend | Warnings / error |', '|---:|---|---|---|---|', rows, '', 'Successful scenes are preserved. Resume retries only failed, paused, pending or cancelled scenes.'].join('\n')
    fs.writeFileSync(mdPath, markdown)
    const cards = operation.scenes.map((scene) => {
      const images = (scene.proofs?.length ? scene.proofs : scene.proof ? [scene.proof] : []).map((proof) => `<img src="${pathToFileURL(proof).href}" loading="lazy" alt="Scene ${scene.number} preview">`).join('')
      const files = (scene.blendFiles || []).map((file) => `<a href="${pathToFileURL(file).href}">${escapeHtml(path.basename(file))}</a>`).join('<br>')
      return `<article class="${scene.status}"><h2>S${String(scene.number).padStart(2, '0')} · ${escapeHtml(scene.heading)}</h2><p><b>${escapeHtml(scene.status)}</b></p><div class="previews">${images || '<span>No preview</span>'}</div><p>${files}</p>${scene.error ? `<pre>${escapeHtml(scene.error)}</pre>` : ''}${scene.warnings?.length ? `<pre>${escapeHtml(scene.warnings.join('\n'))}</pre>` : ''}</article>`
    }).join('\n')
    const html = `<!doctype html><meta charset="utf-8"><title>Blender previz report</title><style>body{background:#111318;color:#ece8df;font:14px system-ui;padding:24px}main{max-width:1500px;margin:auto}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:14px}article{background:#1b1e25;border:1px solid #343945;border-radius:10px;padding:14px}article.error{border-color:#d64b60}.previews{display:grid;grid-template-columns:repeat(3,1fr);gap:4px;min-height:70px}.previews img{width:100%;background:#000}pre{white-space:pre-wrap;color:#ef9aa9;font-size:11px}a{color:#9dc7ff}h1,h2{font-family:system-ui}h2{font-size:15px}</style><main><h1>Blender previz report — ${escapeHtml(operation.filmName)}</h1><p>${operation.id} · ${escapeHtml(operation.mode)} · ${operation.completed}/${operation.total} ready · ${operation.failed} failed</p><div class="grid">${cards}</div><p>Retry preserves successful scenes and returns validation errors to the designer.</p></main>`
    fs.writeFileSync(htmlPath, html)
    return { html: htmlPath, markdown: mdPath, createdAt: now(), successful: operation.completed, failed: operation.failed }
  }

  cancel(id) {
    const run = this.active.get(id)
    if (!run) return false
    run.cancel = true
    const operation = this.operations.get(id)
    operation.status = 'cancelling'
    for (const scene of operation.scenes) if (['designing', 'building', 'validating', 'rendering', 'importing'].includes(scene.status)) scene.status = 'cancelled'
    this.write(operation)
    this.blender.cancelBuild?.()
    this.cancelDesigner?.()
    return true
  }

  resume(id, { sceneIds = null } = {}) {
    if (this.active.size) throw new Error('A Blender MCP build is already running. Wait for it or cancel it first.')
    const operation = this.get(id)
    if (operation.mode === 'agent-designed' && !(this.designerReady ? this.designerReady() : this.designer)) throw new Error('Agent-designed mode needs Hermes. Install it in Settings → Agents, or retry the scenes as templates instead.')
    const todo = operation.scenes.filter((s) => ['pending', 'error', 'paused', 'cancelled'].includes(s.status) && (!sceneIds?.length || sceneIds.includes(s.id)))
    if (!todo.length) throw new Error('No failed or paused scenes need rebuilding.')
    operation.status = 'running'
    operation.error = null
    for (const scene of todo) {
      scene.previousError = scene.error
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

  async validate(id, { sceneIds = null } = {}) {
    const operation = this.get(id)
    if (['running', 'cancelling'].includes(operation.status)) throw new Error('Wait for the Blender build to finish before validating it.')
    const scenes = operation.scenes.filter((scene) => scene.dir && scene.blendFiles?.length && (!sceneIds?.length || sceneIds.includes(scene.id)))
    if (!scenes.length) throw new Error('No built scenes match this validation request.')
    const results = []
    for (const scene of scenes) {
      try {
        results.push(await this.inspectRecord(operation, scene))
      } catch (error) {
        scene.warnings = [...(scene.warnings || []), error.message]
        results.push({ sceneId: scene.id, file: scene.blendFiles[0], proof: null, warnings: [error.message], error: error.message })
      }
      this.write(operation)
    }
    return { operationId: id, scenes: results }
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

  // Render one already-built scene on its own (the build queue leaves rendering off by default: most scenes
  // are rendered by hand in Blender, or not at all). Matches the queue's render step: build the .blend's
  // shots, then attach any renders that match a shot as its guidance video.
  async renderScene(id, sceneId) {
    const operation = this.get(id)
    if (this.active.has(id)) throw new Error('This operation is still running its queue.')
    const scene = operation.scenes.find((s) => s.id === sceneId)
    if (!scene) throw new Error('No such scene in this operation.')
    if (!scene.dir || !scene.blendFiles?.length) throw new Error('Build the scene first: there is no .blend to render.')
    scene.status = 'rendering'
    scene.error = null
    this.write(operation)
    try {
      const built = await this.blender.build(scene.dir, { onProgress: (p) => { scene.progress = p; this.write(operation) } })
      scene.renders = (built.added || []).filter((r) => r.bundle === scene.dir)
      scene.progress = null
      scene.status = 'importing'
      this.write(operation)
      const attached = this.blender.attachGuidance(operation.filmId, scene.dir)
      scene.attached = attached.attached || []
      scene.warnings = [...(scene.warnings || []), ...(attached.missed || [])]
      scene.status = 'attached'
      this.write(operation)
    } catch (error) {
      scene.status = 'error'
      scene.error = error.message
      scene.progress = null
      this.write(operation)
      throw error
    }
    operation.report = this.writeReport(operation)
    this.write(operation)
    return this.get(id)
  }

  saveDesign(designId, { render = false, takes = false, includeStoryboard = true } = {}) {
    const design = this.designs.get(designId)
    return this.start(design.filmId, { sceneIds: [design.sceneId], designs: { [design.sceneId]: design }, render, takes, includeStoryboard, mode: 'design-ready' })
  }

  latestFileForDesign(designId) {
    const design = this.designs.get(designId)
    this.reloadOperations()
    const candidates = [...this.operations.values()].flatMap((operation) => operation.scenes.filter((scene) => operation.filmId === design.filmId && scene.id === design.sceneId && scene.blendFiles?.length && fs.existsSync(scene.blendFiles[0])).map((scene) => ({ file: scene.blendFiles[0], at: scene.validationAt || operation.updatedAt })))
    candidates.sort((a, b) => String(b.at).localeCompare(String(a.at)))
    if (!candidates.length) throw new Error('This design has no saved .blend yet. Call save_blend first.')
    return candidates[0].file
  }

  resolveFile({ designId = null, file = null, operationId = null, sceneId = null } = {}) {
    if (file) {
      if (!fs.existsSync(file)) throw new Error(`Blend file does not exist: ${file}`)
      return file
    }
    if (operationId) {
      const operation = this.get(operationId)
      const scene = operation.scenes.find((item) => (!sceneId || item.id === sceneId) && item.blendFiles?.length)
      if (!scene) throw new Error('No saved scene file matches this operation.')
      return scene.blendFiles[0]
    }
    if (designId) return this.latestFileForDesign(designId)
    throw new Error('Supply designId, operationId or file.')
  }

  // A generated world (worlds.js) into Blender, grounded so characters and cameras stage reliably.
  importWorld({ file, saveAs = null } = {}) {
    return this.blender.importWorld(file, { saveAs })
  }

  async readTextBlock({ name, ...source }) {
    const file = this.resolveFile(source)
    const result = await this.blender.inspectBlend(file, { textBlock: name })
    if (!result.textBlock?.found) throw new Error(`${name} is not in ${path.basename(file)}.`)
    return { file, ...result.textBlock }
  }

  async describeScene({ designId = null, ...source }) {
    if (designId && !source.file && !source.operationId) {
      try {
        const file = this.latestFileForDesign(designId)
        return { design: this.designs.get(designId), saved: await this.blender.inspectBlend(file) }
      } catch (error) {
        if (!/no saved \.blend/i.test(error.message)) throw error
      }
      return { design: this.designs.get(designId), saved: null }
    }
    return { design: null, saved: await this.blender.inspectBlend(this.resolveFile(source)) }
  }

  async renderPreview({ frames = null, ...source }) {
    const file = this.resolveFile(source)
    const dir = path.join(path.dirname(file), '..', 'review')
    const result = await this.blender.inspectBlend(file, { previews: dir, frames })
    return { file, frames: frames || [result.working.frameStart, result.working.frameStart + Math.floor((result.working.frameEnd - result.working.frameStart) / 2), result.working.frameEnd], previews: result.reviewPreviews || [] }
  }

  async validateScene(source) {
    if (source.operationId) return this.validate(source.operationId, { sceneIds: source.sceneId ? [source.sceneId] : null })
    const file = this.resolveFile(source)
    const validation = await this.blender.inspectBlend(file)
    const warnings = []
    if (!validation.working.sceneBrief) warnings.push('SCENE_BRIEF is missing.')
    if (!validation.working.cameras.length) warnings.push('No shot cameras were created.')
    return { file, warnings, validation }
  }
}
