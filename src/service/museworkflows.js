import fs from 'node:fs'
import path from 'node:path'
import { commitJson } from './json-store.js'
import { requestOfForm, refsOfForm } from './createsetups.js'
import { museGraphToApi, remapMuseGuiModels } from './museapi.js'
import { DMAD_LORA, DIRECTOR_TYPE, TIMELINE_WIDGET, buildSceneWorkflow, loraKey, locateScene, segmentText, setWidgetValue, widgetValue } from './muse.js'

const MODEL_FILE = /\.(safetensors|gguf|ggml|ckpt|pt|pth|bin)$/i
const LOCAL_PATH = /^([a-z]:[\\/]|\/)/i
const clone = (value) => JSON.parse(JSON.stringify(value))
const now = () => new Date().toISOString()

const PROMPT_SECTIONS = /(^|\n)\s*(integrated_multimodal_description|detailed_description|overall_soundscape|non_diegetic_music|subject_definitions|summary|retention_analysis)\s*:/g
function splitPromptSections(prompt) {
  const text = String(prompt || '').trim()
  const marks = []
  let m
  PROMPT_SECTIONS.lastIndex = 0
  while ((m = PROMPT_SECTIONS.exec(text))) marks.push({ name: m[2], start: m.index + m[0].length, at: m.index })
  const out = { _head: marks.length ? text.slice(0, marks[0].at).trim() : text }
  marks.forEach((mk, i) => {
    out[mk.name] = text.slice(mk.start, i + 1 < marks.length ? marks[i + 1].at : text.length).trim()
  })
  return out
}

const remapTags = (text, map) => String(text || '').replace(/<(Picture|Video|Audio|Subject)\s+(\d+)>/g, (all) => map[all] || all)
const firstWord = (value) => String(value || '').trim().split(/\s+/)[0].toLowerCase()

function pictureMeta(pic) {
  const person = pic.person
  if (pic.role === 'person' && person) {
    return {
      name: person.name,
      description: [person.description, person.outfit ? `wearing ${person.outfit}` : null].filter(Boolean).join(', '),
      retention: 'partially_preserved'
    }
  }
  if (pic.role === 'prop') return { name: pic.prop?.name || 'Prop', description: pic.prop?.description || pic.roleHint || '', retention: 'fully_preserved' }
  if (pic.role === 'sketch') return { name: 'Opening frame', description: 'the opening storyboard frame reference for [Shot 1], defining initial framing and placement', retention: 'fully_preserved' }
  if (pic.role === 'beatImage') return { name: `Beat ${pic.beatIndex || ''}`.trim(), description: pic.roleHint || 'storyboard reference frame', retention: 'partially_preserved' }
  if (pic.role === 'locationAngle') return { name: `${pic.location?.name || 'Location'} ${pic.view || 'angle'}`.trim(), description: pic.roleHint || 'alternate view of the location', retention: 'partially_preserved' }
  return { name: pic.location?.name || 'Reference', description: pic.roleHint || '', retention: 'fully_preserved' }
}
const safeId = (value, label) => {
  const id = String(value || '')
  if (!/^[A-Za-z0-9_-]+$/.test(id)) throw new Error(`Invalid ${label}.`)
  return id
}

// A character preset's full H3 stack, as Create loads it (plan.js node 1001): the main LoRA plus every
// additional H3 LoRA in the character's bible (models.h3.loras), at its own strength (0 is kept as 0).
function characterLoraList(rec) {
  if (!rec?.lora) return []
  const out = [{ name: rec.lora, strength: rec.strength ?? 0.8 }]
  for (const extra of rec.models?.h3?.loras || []) {
    const name = extra?.name || extra
    if (name) out.push({ name, strength: extra?.strength ?? 0.8 })
  }
  return out
}

export function directorTimeline(graph) {
  const node = graph?.nodes?.find((n) => n.type === DIRECTOR_TYPE)
  if (!node) throw new Error('The workflow has no Muse Minimax Director node.')
  const raw = widgetValue(node, TIMELINE_WIDGET)
  const timeline = typeof raw === 'string' ? JSON.parse(raw || '{}') : raw || {}
  return { node, timeline }
}

// True when the Director node carries no references and no CUT text at all (for example after an older
// positional widget misalignment wiped the timeline in the browser).
export function directorTimelineIsBlank(graph) {
  try {
    const { timeline } = directorTimeline(graph)
    const hasCharacter = (timeline.characters || []).some((c) => c && (c.file || c.image_b64))
    const hasBackground = !!(timeline.background && (timeline.background.file || timeline.background.image_b64))
    const hasVideo = (timeline.refVideos || []).some((v) => v && v.file)
    const hasAudio = (timeline.refAudios || []).some((a) => a && a.file)
    const hasPrompt = (timeline.chunks || []).some((chunk) =>
      (chunk.segments || []).some((s) => String(s?.prompt || '').trim()) || String(chunk?.prompt_gen_committed_text || '').trim()
    )
    return !(hasCharacter || hasBackground || hasVideo || hasAudio || hasPrompt)
  } catch {
    return false
  }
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
  const loraNodes = graph.nodes.filter((n) => n.type === 'LoraLoaderModelOnly' && n.mode !== 2 && n.mode !== 4)
  const speedKey = loraKey(graph.iv_muse?.speedLora)
  const stackedLoras = speedKey ? loraNodes.filter((n) => loraKey(widgetValue(n, 0)) !== speedKey) : loraNodes.slice(1)
  if (stackedLoras.length > 4) warnings.push(`${stackedLoras.length} LoRAs stacked on one workflow is heavy stacking: past four they fight each other more than they add.`)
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
  for (const person of timeline.characters || []) {
    const file = person?.file
    if (!file || LOCAL_PATH.test(file) || fs.existsSync(file)) continue
    const original = graph.iv_muse?.localMedia?.[file]
    if (!original || !fs.existsSync(original)) warnings.push(`${person.name || 'A character'} uses a file already staged in ComfyUI.`)
  }
  return { issues, warnings, seconds: total, chunkSeconds: chunk, shots: segments.length, models: [...models].sort() }
}

export class MuseWorkflows {
  // setups: () => the CreateSetups store (createsetups.js) or null: when a shot has an approved Create setup,
  // the Director workflow is built from that snapshot — never from a live, possibly draft, form.
  constructor({ dataDir, templateFile, productions, characters, localInputDir = () => null, setups = null }) {
    this.dir = path.join(dataDir, 'muse')
    this.templateFile = templateFile
    this.productions = productions
    this.characters = characters
    this.localInputDir = localInputDir
    this.setups = setups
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
      const shots = located.shot ? [located.shot] : located.scene.shots || []
      const hasStory = shots.some((sh) => String(sh.prompt || sh.action || '').trim())
      // A blank saved timeline is repopulated automatically from the scene/shot in the project.
      if (hasStory && directorTimelineIsBlank(graph)) {
        return this.build(located, { filmId, sceneId, shotId, expectedRevision: graph.revision || null, previousMeta: graph.iv_muse })
      }
      return graph
    }
    const old = regen && fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
    return this.build(located, { filmId, sceneId, shotId, expectedRevision: old?.revision || null, previousMeta: old?.iv_muse || null })
  }

  // Regenerates the Director workflow of every scene with shots in a film from its current storyboard
  // (cast faces, location picture, CUT prompts, durations, LoRAs, previz and voice lines). With includeShots,
  // every shot's single-shot workflow is regenerated too. Empty scenes are skipped rather than failing the batch.
  async rebuildAll({ filmId, includeShots = false } = {}) {
    const film = await this.productions().view(filmId)
    if (!film) throw new Error('Film not found.')
    const rebuilt = []
    const skipped = []
    for (const scene of film.scenes || []) {
      const sceneTitle = scene.heading || scene.location || scene.id
      const shots = (scene.shots || []).filter((s) => !s.cut)
      if (!shots.length) {
        skipped.push({ sceneId: scene.id, title: sceneTitle, reason: 'No shots in this scene yet.' })
        continue
      }
      const file = this.file(filmId, scene.id)
      const old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null
      const graph = await this.build({ film, scene, shot: null }, { filmId, sceneId: scene.id, shotId: null, expectedRevision: old?.revision || null, previousMeta: old?.iv_muse || null })
      rebuilt.push({ sceneId: scene.id, shotId: null, scope: 'scene', title: sceneTitle, cuts: directorTimeline(graph).timeline.chunks.reduce((n, c) => n + (c.segments || []).length, 0) })
      if (includeShots) {
        for (const shot of shots) {
          const shotFile = this.file(filmId, scene.id, shot.id)
          const oldShot = fs.existsSync(shotFile) ? JSON.parse(fs.readFileSync(shotFile, 'utf8')) : null
          await this.build({ film, scene, shot }, { filmId, sceneId: scene.id, shotId: shot.id, expectedRevision: oldShot?.revision || null, previousMeta: oldShot?.iv_muse || null })
          rebuilt.push({ sceneId: scene.id, shotId: shot.id, scope: 'shot', title: shot.action || shot.id })
        }
      }
    }
    return { rebuilt, skipped, total: rebuilt.length }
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

  async build(located, { filmId, sceneId, shotId, expectedRevision = null, previousMeta = null }) {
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
    const createBundle = await this.fromCreateRequests(film, scene, shots, people)
    const bundle = createBundle || {
      segments: shots.map((sh) => ({
        prompt: sh.prompt || segmentText(sh),
        seconds: sh.seconds,
        speakers: (sh.characters || []).map((name) => characters.findIndex((c) => c.name.toLowerCase() === String(name).trim().toLowerCase())).filter((i) => i >= 0)
      })),
      characters,
      refVideos,
      refAudios,
      background,
      loras: people.flatMap((x) => characterLoraList(x.rec)),
      speedLora: undefined
    }
    const speedLora = bundle.speedLora || DMAD_LORA
    const speedKey = loraKey(speedLora)
    const speedBase = speedLora.split('/').pop().toLowerCase()
    bundle.speedLora = speedLora
    bundle.loras = (bundle.loras || []).filter((l) => l?.name && loraKey(l.name) !== speedKey && String(l.name).replace(/\\/g, '/').split('/').pop().toLowerCase() !== speedBase)
    const graph = buildSceneWorkflow(this.template(), bundle)
    if (createBundle?.chunkStyle) {
      const { timeline } = directorTimeline(graph)
      if (timeline.chunks[0]) Object.assign(timeline.chunks[0], createBundle.chunkStyle)
      setWidgetValue(directorTimeline(graph).node, TIMELINE_WIDGET, JSON.stringify(timeline))
    }
    const { node } = directorTimeline(graph)
    const seconds = createBundle?.totalSeconds || shots.reduce((sum, sh) => sum + (Number(sh.seconds) || 7.5), 0)
    setWidgetValue(node, 5, seconds)
    setWidgetValue(node, 6, Math.min(15, seconds))
    graph.iv_muse = {
      ...this.metadata(located, filmId, sceneId, shotId),
      ...(previousMeta?.createdAt ? { createdAt: previousMeta.createdAt } : {}),
      ...(previousMeta?.localMedia ? { localMedia: previousMeta.localMedia } : {}),
      ...(previousMeta?.projectId ? { projectId: previousMeta.projectId } : {}),
      speedLora: bundle.speedLora || DMAD_LORA,
      loras: bundle.loras || [],
      notes: [...notes, ...(createBundle?.notes || [])]
    }
    return this.save({ filmId, sceneId, shotId, graph, expectedRevision })
  }

  // Uses the exact same shotRequest() builder as Create ("Open in Create" / Film it) so the Director workflow
  // carries the same images (sketch, location, cast faces + outfits, props, beat frames, location angles),
  // guidance/previz videos, voice lines, H3 prompt sections and LoRAs — for both Local and RunPod ComfyUI.
  // A shot with an approved Create setup (Tushar's plan) is built from that snapshot instead: the approved
  // parameters are the contract, a draft never reaches the workflow.
  async fromCreateRequests(film, scene, shots, people) {
    const productions = this.productions()
    if (typeof productions?.shotRequest !== 'function') return null
    const approvedNotes = []
    const requests = []
    for (const sh of shots) {
      const approved = this.setups?.()?.approvedFor(film.id, scene.id, sh.id)
      if (approved) {
        requests.push({ shot: sh, req: { input: requestOfForm(approved.form), storyBuilderRefs: refsOfForm(approved.form) }, approved: true })
        approvedNotes.push(`Built from the approved Create ${approved.inherited ? 'scene setup' : 'setup'} (v${approved.version}, ${approved.approvedAt?.slice(0, 10) || 'undated'}).`)
        continue
      }
      const req = await productions.shotRequest(film.id, sh.id, { allRefs: true }).catch(() => null)
      if (!req?.storyBuilderRefs && !req?.input?.media?.length) return null
      requests.push({ shot: sh, req })
    }
    if (!requests.length) return null

    const characters = []
    const picSlotByFile = new Map()
    const overflowPics = new Map()
    const refVideos = []
    const refAudios = []
    const loras = new Map()
    const loraNotes = new Set()
    const segments = []
    const styles = []
    const soundscapes = []
    const musics = []
    let background = null
    let totalSeconds = 0

    // Same LoRA file added twice (e.g. on a character and in the film's Look) loads once, keeping the first
    // strength; strength 0 is kept as 0 rather than treated as "unset".
    const addLora = (name, strength = 0.8) => {
      const clean = String(name || '').replace(/\\/g, '/').replace(/^loras\//i, '')
      const key = loraKey(clean)
      if (!key) return
      const num = Number(strength)
      const value = Number.isFinite(num) ? num : 0.8
      const prev = loras.get(key)
      if (prev) {
        if (prev.strength !== value) loraNotes.add(`${clean.split('/').pop()} is listed more than once; using strength ${prev.strength}.`)
        return
      }
      loras.set(key, { name: clean, strength: value })
    }
    const catalog = this.characters()
    const castByName = new Map()
    for (const c of film.cast || []) {
      const full = String(c?.as || '').trim().toLowerCase()
      if (full && !castByName.has(full)) castByName.set(full, c)
      const first = firstWord(full)
      if (first && !castByName.has(first)) castByName.set(first, c)
    }
    const recFor = (cast, name) => {
      const byId = cast?.characterId ? catalog.find((c) => c.id === cast.characterId) : null
      if (byId) return byId
      const key = String(name || cast?.as || '').trim().toLowerCase()
      return catalog.find((c) => String(c.name || '').trim().toLowerCase() === key || firstWord(c.name) === firstWord(key)) || null
    }

    // Create's LoRA order (plan.js): character stack first (node 1001: shot's main character + bible H3 LoRAs,
    // then any other LoRA-backed cast in the scene so every shot of a multi-shot Director run keeps its LoRA),
    // then the film's Look / style LoRAs (node 410: extraLoras).
    const triggers = new Map()
    for (const { shot: sh, req } of requests) {
      const charId = (req.input?.character && req.input.character !== 'none' && req.input.character) || (sh.character && sh.character !== 'none' && sh.character)
      const shotChar = charId ? catalog.find((c) => c.id === charId) : null
      if (shotChar) {
        for (const l of characterLoraList(shotChar)) addLora(l.name, l.strength)
        triggers.set(sh.id, String(shotChar.trigger || '').trim() || firstWord(shotChar.name) || 'the main character')
      }
      for (const person of req.storyBuilderRefs?.people || []) {
        const key = String(person?.name || '').trim().toLowerCase()
        const cast = castByName.get(key) || castByName.get(firstWord(key))
        for (const l of characterLoraList(recFor(cast, person?.name))) addLora(l.name, l.strength)
      }
    }
    for (const person of people) {
      for (const l of characterLoraList(person.rec || recFor(person.cast, person.name))) addLora(l.name, l.strength)
    }
    for (const { req } of requests) {
      for (const extra of req.input?.extraLoras || []) addLora(extra?.name || extra, extra?.strength ?? 0.8)
    }

    requests.forEach(({ shot: sh, req }, shotIdx) => {
      const refs = req.storyBuilderRefs || { pictures: [], videos: [], audios: [] }
      const seconds = Number(req.input?.seconds ?? sh.seconds) || 5
      totalSeconds += seconds
      // Create swaps {char} for the character's trigger word in the graph (StringReplace node 903); the Director
      // has no such node, so each CUT's text gets the shot character's trigger here.
      const trigger = triggers.get(sh.id)
      const withTrigger = (text) => (trigger ? String(text || '').replace(/\{char\}/g, trigger) : String(text || ''))

      const tagMap = {}
      const pictures = refs.pictures?.length ? refs.pictures : (req.input?.media || []).filter((m) => m.kind === 'picture')
      const locPic = pictures.find((p) => p.role === 'location') || null
      // Create numbers <Subject N> as location first (when present), then people, then props.
      // The Director numbers <Subject N> one-to-one with characters[] (1..K), then background (K+1).
      // Location tags stay as placeholders until every shot's characters[] slots are known.
      let createSubjectNum = locPic ? 1 : 0
      if (locPic) tagMap['<Subject 1>'] = '__BG_SUBJ__'

      const nonLoc = pictures.filter((p) => p !== locPic)
      for (const pic of nonLoc) {
        const isSubject = pic.role === 'person' || pic.role === 'prop'
        if (isSubject) createSubjectNum += 1
        if (!pic.file) continue
        let slot = picSlotByFile.get(pic.file)
        if (slot === undefined && characters.length < 9) {
          slot = characters.length
          picSlotByFile.set(pic.file, slot)
          const meta = pictureMeta(pic)
          characters.push({ name: meta.name, file: pic.file, description: meta.description, retention: meta.retention })
        }
        if (slot !== undefined) {
          if (pic.tag) tagMap[pic.tag] = `<Picture ${slot + 1}>`
          if (isSubject && createSubjectNum > 0) tagMap[`<Subject ${createSubjectNum}>`] = `<Subject ${slot + 1}>`
        } else {
          const meta = pictureMeta(pic)
          if (pic.tag) tagMap[pic.tag] = overflowPics.get(pic.file) || meta.name || 'the reference'
        }
      }
      if (locPic?.file) {
        if (locPic.tag) tagMap[locPic.tag] = '__BG_PIC__'
        if (!background) {
          const locName = locPic.location?.name || scene.location || 'the location'
          const locDesc = String(locPic.location?.description || '').trim().replace(/[.\s]+$/, '')
          background = {
            file: locPic.file,
            description: locDesc ? `${locName}: ${locDesc}` : locName,
            retention: 'fully_preserved'
          }
        }
      }

      const videos = refs.videos?.length ? refs.videos : (req.input?.media || []).filter((m) => m.kind === 'video')
      videos.forEach((v) => {
        const existing = v.file ? refVideos.findIndex((x) => x.file === v.file) : -1
        const slot = existing >= 0 ? existing : refVideos.length
        if (v.tag) tagMap[v.tag] = `<Video ${slot + 1}>`
        if (v.file && existing < 0) refVideos.push({ file: v.file, name: `S${shotIdx + 1} ${v.role || 'guidance'}`, description: '' })
      })
      const audios = refs.audios?.length ? refs.audios : (req.input?.media || []).filter((m) => m.kind === 'audio')
      audios.forEach((a) => {
        const existing = a.file ? refAudios.findIndex((x) => x.file === a.file) : -1
        const slot = existing >= 0 ? existing : refAudios.length
        if (a.tag) tagMap[a.tag] = `<Audio ${slot + 1}>`
        if (a.file && existing < 0) refAudios.push({ file: a.file, name: a.speaker || `S${shotIdx + 1} voice`, description: a.roleHint || '' })
      })

      const speakerName = sh.speaker || refs.people?.[0]?.name || sh.characters?.[0]
      const speakerPic = speakerName
        ? pictures.find((p) => p.role === 'person' && p.person?.name && (p.person.name === speakerName || firstWord(p.person.name) === firstWord(speakerName)))
        : null
      const speakerSlot = speakerPic?.file ? picSlotByFile.get(speakerPic.file) : undefined
      const speakers = speakerSlot !== undefined && speakerSlot < 9 ? [speakerSlot] : []

      const sections = splitPromptSections(withTrigger(req.input?.prompt || sh.prompt || segmentText(sh)))
      const body = sections.detailed_description || sections.integrated_multimodal_description || sections._head || withTrigger(sh.prompt || segmentText(sh))
      const lines = body.split(/\n+/).map((l) => l.trim()).filter(Boolean)
      if (lines.length === 1) {
        const inline = lines[0].match(/^((?:Live-action|2D anime|Stylized 3D)\b[\s\S]*?)\s*(\[Shot 1\][\s\S]*)$/)
        if (inline) lines.splice(0, 1, inline[1], inline[2])
      }
      const styleLine = lines.length > 1 && !/^\[Shot \d+\]|^At \d{2}:/.test(lines[0]) ? remapTags(lines.shift(), tagMap) : ''
      const cutText = remapTags(lines.join('\n\n'), tagMap).replace(/^\[Shot \d+\]\s*/i, '')
      if (styleLine && !styles.includes(styleLine)) styles.push(styleLine)
      const sound = sections.overall_soundscape ? remapTags(sections.overall_soundscape, tagMap).trim() : ''
      if (sound && !soundscapes.includes(sound)) soundscapes.push(sound)
      const music = sections.non_diegetic_music ? remapTags(sections.non_diegetic_music, tagMap).trim() : ''
      if (music && music !== 'N/A' && !musics.includes(music)) musics.push(music)
      segments.push({ prompt: cutText, seconds, speakers })
    })

    if (!characters.length && !background && !refVideos.length && !segments.some((s) => s.prompt)) return null
    const bgPicTag = background ? `<Picture ${characters.length + 1}>` : 'the location'
    const bgSubjTag = background ? `<Subject ${characters.length + 1}>` : scene.location || 'the location'
    const resolveBg = (text) => String(text || '').replace(/__BG_PIC__/g, bgPicTag).replace(/__BG_SUBJ__/g, bgSubjTag)
    const notes = [
      ...(overflowPics.size ? [`${overflowPics.size} extra reference image(s) exceeded the Director's 9-image limit and were described by name.`] : []),
      ...loraNotes,
      ...approvedNotes
    ]
    return {
      segments: segments.map((s) => ({ ...s, prompt: resolveBg(s.prompt) })),
      characters,
      background,
      refVideos: refVideos.slice(0, 3),
      refAudios: refAudios.slice(0, 3),
      loras: [...loras.values()],
      speedLora: undefined,
      chunkStyle: {
        style_line: styles.length ? `${styles.map(resolveBg).join('\n')}\n` : '\n',
        overall_soundscape: soundscapes.length ? `${soundscapes.map(resolveBg).join(' ')}\n` : '\n',
        non_diegetic_music: musics.length ? `${musics.map(resolveBg).join(' ')}\n` : '\n'
      },
      totalSeconds,
      notes
    }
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
