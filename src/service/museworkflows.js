import fs from 'node:fs'
import path from 'node:path'
import { commitJson } from './json-store.js'
import { museGraphToApi, remapMuseGuiModels } from './museapi.js'
import { DIRECTOR_TYPE, TIMELINE_WIDGET, buildSceneWorkflow, locateScene, segmentText, setWidgetValue, widgetValue } from './muse.js'

const MODEL_FILE = /\.(safetensors|gguf|ggml|ckpt|pt|pth|bin)$/i
const LOCAL_PATH = /^([a-z]:[\\/]|\/)/i
const clone = (value) => JSON.parse(JSON.stringify(value))
const now = () => new Date().toISOString()
const safeId = (value, label) => {
  const id = String(value || '')
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error(`Invalid ${label}.`)
  return id
}

export function directorTimeline(graph) {
  const node = graph?.nodes?.find((n) => n.type === DIRECTOR_TYPE)
  if (!node) throw new Error('The workflow has no Muse Minimax Director node.')
  const raw = widgetValue(node, TIMELINE_WIDGET)
  const timeline = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw || {}
  return { node, timeline }
}

export function validateMuseWorkflow(graph) {
  const issues = []
  const warnings = []
  if (!Array.isArray(graph?.nodes) || !Array.isArray(graph?.links)) return { issues: ['This is not a ComfyUI editor workflow.'], warnings, seconds: 0, shots: 0, models: [] }
  let node
  let timeline
  try {
    ;({ node, timeline } = directorTimeline(graph))
  } catch (err) {
    return { issues: [err.message], warnings, seconds: 0, shots: 0, models: [] }
  }
  const segments = (timeline.chunks || []).flatMap((chunk) => chunk.segments || [])
  if (!segments.length) issues.push('Add at least one CUT to the Director timeline.')
  segments.forEach((segment, i) => {
    if (!String(segment.prompt || '').trim()) issues.push(`CUT ${i + 1} has no prompt.`)
    if (!(Number(segment.duration_hint) > 0)) issues.push(`CUT ${i + 1} needs a duration above zero.`)
  })
  const total = Number(widgetValue(node, 5)) || segments.reduce((sum, segment) => sum + (Number(segment.duration_hint) || 0), 0)
  const chunk = Number(widgetValue(node, 6)) || Math.min(15, total)
  if (!(total > 0)) issues.push('Total duration must be above zero.')
  if (!(chunk > 0 && chunk <= 15)) issues.push('Chunk duration must be above zero and no more than 15 seconds.')
  if ((timeline.characters || []).filter(Boolean).length > 9) issues.push('Reference mode accepts at most 9 character images.')
  if ((timeline.refVideos || []).filter(Boolean).length > 3) issues.push('The Director accepts at most 3 reference videos.')
  if ((timeline.refAudios || []).filter(Boolean).length > 3) issues.push('The Director accepts at most 3 reference audio clips.')
  const media = [...(timeline.characters || []), ...(timeline.refVideos || []), ...(timeline.refAudios || []), timeline.background].filter(Boolean)
  for (const item of media) {
    if (LOCAL_PATH.test(item.file || '') && !fs.existsSync(item.file)) issues.push(`Media is missing: ${item.name || item.file}`)
  }
  const models = new Set()
  const visit = (value) => {
    if (typeof value === 'string' && MODEL_FILE.test(value)) models.add(value)
    else if (Array.isArray(value)) value.forEach(visit)
  }
  for (const n of graph.nodes) visit(n.widgets_values)
  for (const person of timeline.characters || []) if (person?.file && !LOCAL_PATH.test(person.file) && !fs.existsSync(person.file)) warnings.push(`${person.name || 'A character'} uses a file already staged in ComfyUI.`)
  return { issues, warnings, seconds: total, chunkSeconds: chunk, shots: segments.length, models: [...models].sort() }
}

export class MuseWorkflows {
  constructor({ dataDir, templateFile, productions, characters, localInputDir = () => null }) {
    this.dir = path.join(dataDir, 'muse')
    this.templateFile = templateFile
    this.productions = productions
    this.characters = characters
    this.localInputDir = localInputDir
  }

  file(filmId, sceneId, shotId = null) {
    const film = safeId(filmId, 'film id')
    const scene = safeId(sceneId, 'scene id')
    const shot = shotId ? `-${safeId(shotId, 'shot id')}` : ''
    return path.join(this.dir, film, `${scene}${shot}.json`)
  }

  slug(filmId, sceneId, shotId = null) {
    return `${filmId}-${sceneId}${shotId ? `-${shotId}` : ''}.json`
  }

  saved(filmId, sceneId, shotId = null) {
    return fs.existsSync(this.file(filmId, sceneId, shotId))
  }

  template() {
    return JSON.parse(fs.readFileSync(this.templateFile, 'utf8'))
  }

  async locate(filmId, sceneId, shotId = null) {
    return locateScene(this.productions(), filmId, sceneId, shotId)
  }

  async get({ filmId, sceneId = null, shotId = null, regen = false } = {}) {
    const located = await this.locate(filmId, sceneId, shotId)
    sceneId = located.scene.id
    const file = this.file(filmId, sceneId, shotId)
    if (!regen && fs.existsSync(file)) {
      const graph = JSON.parse(fs.readFileSync(file, 'utf8'))
      graph.iv_muse ||= this.metadata(located, filmId, sceneId, shotId)
      return graph
    }
    return this.build(located, { filmId, sceneId, shotId })
  }

  metadata({ film, scene, shot }, filmId, sceneId, shotId) {
    return {
      version: 1,
      filmId,
      sceneId,
      shotId: shotId || null,
      scope: shotId ? 'shot' : 'scene',
      title: shot ? `${scene.heading || scene.location || 'Scene'} · ${shot.action || 'Shot'}` : scene.heading || scene.location || 'Scene',
      filmName: film.name,
      notes: [],
      createdAt: now(),
      updatedAt: now()
    }
  }

  async build(located, { filmId, sceneId, shotId }) {
    const { film, scene, shot } = located
    const shots = shot ? [shot] : scene.shots || []
    if (!shots.length) throw new Error('This scene has no shots yet — break the scene down in Projects first.')
    const catalog = this.characters()
    const castByName = new Map((film.cast || []).map((c) => [String(c.as || '').trim().toLowerCase(), c]))
    const seen = new Set()
    const people = []
    for (const sh of shots) {
      for (const name of sh.characters || []) {
        const key = String(name).trim().toLowerCase()
        if (!key || seen.has(key)) continue
        seen.add(key)
        const cast = castByName.get(key)
        const rec = cast && catalog.find((c) => c.id === cast.characterId)
        people.push({ name: String(name).trim(), cast, rec })
      }
    }
    const notes = people
      .filter((x) => x.rec && !x.rec.lora && (x.rec.visualRefmod || x.rec.refmod))
      .map((x) => `${x.name} is a RefMod character (${x.rec.visualRefmod || x.rec.refmod}); add Load H3 RefMods and Apply H3 RefMod nodes to use it.`)
    const characters = people.filter((person) => person.cast?.face).map((person) => ({ name: person.name, file: person.cast.face }))
    const location = (film.locations || []).find((l) => String(l.name || '').trim().toLowerCase() === String(scene.location || '').trim().toLowerCase())
    const background = location?.pictures?.[0] || null
    const refVideos = shots.flatMap((sh, i) => (sh.guidance ? [{ file: sh.guidance, name: `S${i + 1} previz` }] : []))
    const audioSeen = new Set()
    const refAudios = []
    for (const [i, sh] of shots.entries()) {
      const file = sh.voiceLine?.file
      if (!file || audioSeen.has(file)) continue
      audioSeen.add(file)
      refAudios.push({ file, name: `S${i + 1} line` })
    }
    const graph = buildSceneWorkflow(this.template(), {
      segments: shots.map((sh) => ({
        prompt: sh.prompt || segmentText(sh),
        seconds: sh.seconds,
        speakers: (sh.characters || []).map((name) => characters.findIndex((c) => c.name.toLowerCase() === String(name).trim().toLowerCase())).filter((i) => i >= 0)
      })),
      characters,
      refVideos,
      refAudios,
      background,
      loras: people.filter((x) => x.rec?.lora).map((x) => ({ name: String(x.rec.lora).replace(/\\/g, '/'), strength: x.rec.strength ?? 0.8 })),
      speedLora: undefined
    })
    const { node } = directorTimeline(graph)
    const seconds = shots.reduce((sum, sh) => sum + (Number(sh.seconds) || 7.5), 0)
    setWidgetValue(node, 5, seconds)
    setWidgetValue(node, 6, Math.min(15, seconds))
    graph.iv_muse = { ...this.metadata(located, filmId, sceneId, shotId), notes }
    return this.save({ filmId, sceneId, shotId, graph })
  }

  save({ filmId, sceneId, shotId = null, graph, expectedRevision = null, touch = true }) {
    const checked = validateMuseWorkflow(graph)
    if (checked.issues.some((issue) => /Director node|editor workflow|timeline/i.test(issue))) throw new Error(checked.issues.join(' '))
    const file = this.file(filmId, sceneId, shotId)
    const old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
    graph.iv_muse = { ...(old?.iv_muse || {}), ...(graph.iv_muse || {}), filmId, sceneId, shotId: shotId || null, scope: shotId ? 'shot' : 'scene', updatedAt: touch ? now() : old?.iv_muse?.updatedAt || graph.iv_muse?.updatedAt || now() }
    return commitJson(file, graph, { expectedRevision, touch })
  }

  async run({ filmId, sceneId, shotId = null }, studio, { expectedRevision = null } = {}) {
    const located = await this.locate(filmId, sceneId, shotId)
    sceneId = located.scene.id
    let source = await this.get({ filmId, sceneId, shotId })
    if (expectedRevision && Number(source.revision || 1) !== Number(expectedRevision)) throw new Error(`The saved Director workflow changed from revision ${expectedRevision} to ${source.revision || 1}. Queue it again to use the latest edits.`)
    const checked = validateMuseWorkflow(source)
    if (checked.issues.length) throw new Error(`Director preflight: ${checked.issues.join(' ')}`)
    let projectId = shotId ? this.productions().ensureShotProject(filmId, shotId) : source.iv_muse.projectId
    if (projectId) {
      try {
        studio.getProject(projectId)
      } catch {
        projectId = null
      }
    }
    if (!projectId) {
      projectId = studio.createProject(`${located.film.name} · ${located.scene.heading || located.scene.location || 'Scene'} (Director)`, null, null, 'muse', { id: located.film.id, name: located.film.name }).id
    }
    if (source.iv_muse.projectId !== projectId) {
      source.iv_muse.projectId = projectId
      source = this.save({ filmId, sceneId, shotId, graph: source, expectedRevision: source.revision || null, touch: false })
    }
    const staged = await this.stage(source, studio.comfy)
    const schemas = await studio.comfy.realObjectInfo()
    const graph = museGraphToApi(staged, schemas, { manifest: studio.manifest, chosen: studio.models })
    return studio.submitGraph({
      kind: 'muse',
      graph,
      projectId,
      name: `${source.iv_muse.title || 'Director'} · ${source.iv_muse.scope}`,
      plan: { muse: { filmId, sceneId, shotId, revision: source.revision, scope: source.iv_muse.scope }, resolved: {} }
    })
  }

  remapForComfy(source, schemas, { manifest, chosen } = {}) {
    return remapMuseGuiModels(clone(source), schemas, { manifest, chosen })
  }

  stageLocal(source) {
    const input = this.localInputDir()
    if (!input) throw new Error('The local ComfyUI editor is not installed.')
    const graph = clone(source)
    const { timeline } = directorTimeline(graph)
    graph.iv_muse.localMedia ||= {}
    const put = (item) => {
      if (!item?.file) return
      const original = LOCAL_PATH.test(item.file) ? item.file : graph.iv_muse.localMedia[item.file] || path.join(input, item.file)
      if (!fs.existsSync(original)) return
      const relative = path.posix.join('muse', graph.iv_muse.filmId, graph.iv_muse.sceneId, path.basename(original))
      const dest = path.join(input, ...relative.split('/'))
      fs.mkdirSync(path.dirname(dest), { recursive: true })
      if (path.resolve(original) !== path.resolve(dest)) fs.copyFileSync(original, dest)
      graph.iv_muse.localMedia[relative] = original
      item.file = relative
    }
    for (const item of timeline.characters || []) put(item)
    put(timeline.background)
    for (const item of timeline.refVideos || []) put(item)
    for (const item of timeline.refAudios || []) put(item)
    setWidgetValue(directorTimeline(graph).node, TIMELINE_WIDGET, JSON.stringify(timeline))
    return graph
  }

  async stage(source, comfy) {
    const graph = clone(source)
    const { timeline } = directorTimeline(graph)
    const dir = `muse/${graph.iv_muse.filmId}/${graph.iv_muse.sceneId}`
    const uploaded = new Map()
    const put = async (item, label) => {
      if (!item?.file) return
      const local = LOCAL_PATH.test(item.file) ? item.file : graph.iv_muse.localMedia?.[item.file] || (this.localInputDir() ? path.join(this.localInputDir(), item.file) : null)
      if (!local || !fs.existsSync(local)) {
        if (LOCAL_PATH.test(item.file)) throw new Error(`${label} is missing on this PC: ${item.file}`)
        return
      }
      if (!uploaded.has(local)) uploaded.set(local, await comfy.upload(local, dir))
      item.file = uploaded.get(local)
    }
    for (const [i, item] of (timeline.characters || []).entries()) await put(item, `Character ${i + 1}'s face picture`)
    await put(timeline.background, 'The location picture')
    for (const [i, item] of (timeline.refVideos || []).entries()) await put(item, `Reference video ${i + 1}`)
    for (const [i, item] of (timeline.refAudios || []).entries()) await put(item, `Reference audio ${i + 1}`)
    setWidgetValue(directorTimeline(graph).node, TIMELINE_WIDGET, JSON.stringify(timeline))
    return graph
  }
}
