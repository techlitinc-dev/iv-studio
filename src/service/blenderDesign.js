import { createHash, randomUUID } from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'

const now = () => new Date().toISOString()
const copy = (value) => JSON.parse(JSON.stringify(value))
const clamp = (value, min, max) => Math.max(min, Math.min(max, value))
const designIdFor = (filmId, sceneId) => `design_${createHash('sha1').update(`${filmId}:${sceneId}`).digest('hex').slice(0, 16)}`
const vec = (value, fallback = [0, 0, 0]) => Array.isArray(value) && value.length >= 3 ? value.slice(0, 3).map(Number) : [...fallback]

export function applySceneDesign(scene, design) {
  if (!design) return scene
  const { id, filmId, sceneId, createdAt, updatedAt, designRevision, ...compose } = copy(design)
  const next = { ...scene, compose }
  const fps = Number(design.fps) || 24
  let cursor = 1
  const shotStarts = new Map()
  for (const shot of next.shots || []) {
    shotStarts.set(shot.id, cursor)
    cursor += Math.max(1, Math.round((Number(shot.seconds) || 5) * fps)) + 1
  }
  const beatsByShot = new Map()
  for (const beat of design.beats || []) {
    if (!shotStarts.has(beat.shotId)) continue
    const start = shotStarts.get(beat.shotId)
    const item = {
      id: beat.id || `beat_${beat.shotId}_${(beatsByShot.get(beat.shotId)?.length || 0) + 1}`,
      from: Math.max(0, (Number(beat.startFrame) - start) / fps),
      to: Math.max(1 / fps, (Number(beat.endFrame) - start + 1) / fps),
      action: beat.action || '',
      camera: beat.camera || '',
      sound: beat.sound || ''
    }
    if (!beatsByShot.has(beat.shotId)) beatsByShot.set(beat.shotId, [])
    beatsByShot.get(beat.shotId).push(item)
  }
  next.shots = (next.shots || []).map((shot) => beatsByShot.has(shot.id) ? { ...shot, beats: beatsByShot.get(shot.id).sort((a, b) => a.from - b.from) } : shot)
  return next
}

function interpolatedWaypoints(waypoints, startFrame, endFrame) {
  if (!waypoints?.length) return []
  return waypoints.map((point, index) => ({
    ...copy(point),
    frame: Number(point.frame) || Math.round(startFrame + (endFrame - startFrame) * index / Math.max(1, waypoints.length - 1))
  }))
}

export function cameraPreset(spec) {
  const startFrame = Number(spec.startFrame) || 1
  const endFrame = Math.max(startFrame, Number(spec.endFrame) || startFrame + 100)
  const preset = spec.preset || 'fpv'
  const lookAt = vec(spec.lookAt, [0, 0, 1])
  const location = vec(spec.location, [0, -6, 2])
  const lens = Number(spec.lens) || 35
  let keyframes = interpolatedWaypoints(spec.waypoints, startFrame, endFrame)
  if (!keyframes.length && preset.startsWith('orbit')) {
    const degrees = (preset === 'orbit-left' ? 1 : -1) * (Number(spec.degrees) || 90)
    const dx = location[0] - lookAt[0]
    const dy = location[1] - lookAt[1]
    keyframes = Array.from({ length: 9 }, (_, index) => {
      const angle = degrees * Math.PI / 180 * index / 8
      return {
        frame: Math.round(startFrame + (endFrame - startFrame) * index / 8),
        location: [lookAt[0] + dx * Math.cos(angle) - dy * Math.sin(angle), lookAt[1] + dx * Math.sin(angle) + dy * Math.cos(angle), location[2]],
        lookAt,
        lens
      }
    })
  }
  if (!keyframes.length && preset.startsWith('dolly')) {
    const factor = preset === 'dolly-in' ? 0.55 : 1.55
    keyframes = [
      { frame: startFrame, location, lookAt, lens },
      { frame: endFrame, location: lookAt.map((value, index) => value + (location[index] - value) * factor), lookAt, lens }
    ]
  }
  if (!keyframes.length && preset === 'crane-up') {
    keyframes = [
      { frame: startFrame, location, lookAt, lens },
      { frame: endFrame, location: [location[0], location[1], location[2] + (Number(spec.height) || 5)], lookAt, lens }
    ]
  }
  if (!keyframes.length && preset === 'handheld-noise') {
    let seed = Number(spec.seed) || 1
    const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296) - 0.5
    keyframes = Array.from({ length: 9 }, (_, index) => ({
      frame: Math.round(startFrame + (endFrame - startFrame) * index / 8),
      location: location.map((value) => value + random() * (Number(spec.amplitude) || 0.12)),
      lookAt: lookAt.map((value) => value + random() * 0.04),
      lens
    }))
  }
  if (!keyframes.length && preset === 'whip-pan') {
    const endTarget = vec(spec.endLookAt, [lookAt[0] + 5, lookAt[1], lookAt[2]])
    keyframes = [
      { frame: startFrame, location, lookAt, lens },
      { frame: Math.max(startFrame, endFrame - 3), location, lookAt, lens },
      { frame: endFrame, location, lookAt: endTarget, lens }
    ]
  }
  if (!keyframes.length) keyframes = [{ frame: startFrame, location, lookAt, lens }, { frame: endFrame, location, lookAt, lens }]
  return {
    name: spec.name || `Cam_${preset}`,
    preset,
    shotId: spec.shotId || '',
    beatId: spec.beatId || '',
    label: spec.label || '',
    startFrame,
    endFrame,
    lens,
    focusObject: spec.focusObject || '',
    fStop: Number(spec.fStop) || 5.6,
    keyframes: keyframes.map((frame) => ({ ...frame, lens: Number(frame.lens) || lens }))
  }
}

export class BlenderDesigns {
  constructor({ dataDir, films, onChange = () => {} }) {
    this.dir = path.join(dataDir, 'blender', 'scene-designs')
    this.assetsDir = path.join(dataDir, 'blender', 'scene-assets')
    this.films = films
    this.onChange = onChange
    this.items = new Map()
    this.assets = new Map()
    fs.mkdirSync(this.dir, { recursive: true })
    fs.mkdirSync(this.assetsDir, { recursive: true })
    for (const [dir, target] of [[this.dir, this.items], [this.assetsDir, this.assets]]) {
      for (const file of fs.readdirSync(dir).filter((name) => name.endsWith('.json'))) {
        try {
          const value = JSON.parse(fs.readFileSync(path.join(dir, file), 'utf8'))
          target.set(value.id, value)
        } catch {}
      }
    }
  }

  write(value, asset = false) {
    value.updatedAt = now()
    const dir = asset ? this.assetsDir : this.dir
    const tmp = path.join(dir, `${value.id}.${randomUUID()}.tmp`)
    fs.writeFileSync(tmp, JSON.stringify(value, null, 1))
    fs.renameSync(tmp, path.join(dir, `${value.id}.json`))
    ;(asset ? this.assets : this.items).set(value.id, value)
    if (!asset) this.onChange(copy(value))
    return copy(value)
  }

  read(id) {
    try {
      const design = JSON.parse(fs.readFileSync(path.join(this.dir, `${id}.json`), 'utf8'))
      this.items.set(id, design)
      return design
    } catch {
      return this.items.get(id) || null
    }
  }

  get(id) {
    const design = this.read(id)
    if (!design) throw new Error(`No Blender scene design ${id}.`)
    return copy(design)
  }

  find(filmId, sceneId) {
    const design = this.read(designIdFor(filmId, sceneId))
    return design ? copy(design) : null
  }

  scene(filmId, sceneId) {
    const film = this.films().get(filmId)
    const scene = film.scenes.find((item) => item.id === sceneId)
    if (!scene) throw new Error(`Scene ${sceneId} is not in film ${filmId}.`)
    return { film, scene }
  }

  begin({ filmId, sceneId, name, fps = 24, aspect = '16:9', brief = '', reset = false, ...context }) {
    const { scene } = this.scene(filmId, sceneId)
    const id = designIdFor(filmId, sceneId)
    const old = this.read(id)
    const design = old && !reset ? { ...old, name: name || old.name, fps: Number(fps) || old.fps, aspect: aspect || old.aspect, brief: brief || old.brief, ...context } : {
      id,
      filmId,
      sceneId,
      name: name || scene.heading || `Scene ${scene.sceneNumber || ''}`,
      fps: clamp(Number(fps) || 24, 12, 60),
      aspect,
      designRevision: (old?.designRevision || 0) + 1,
      createdAt: now(),
      environment: { ground: true, groundSize: 60, groundColor: [0.5, 0.5, 0.52, 1], skyColor: [0.52, 0.63, 0.76, 1], skyStrength: 1, sunEnergy: 3, sunRotation: [50, 0, 30], timeOfDay: 'DAY' },
      objects: [], curves: [], terrains: [], scatters: [], setPieces: [], vehicles: [], placeholders: [], crowds: [], cameras: [], beats: [], audio: [], textStrips: [], textBlocks: [],
      brief,
      ...context
    }
    return this.write(design)
  }

  update(id, mutate) {
    const design = this.get(id)
    const result = mutate(design)
    this.write(design)
    return result === undefined ? design : result
  }

  setEnvironment(id, environment) {
    return this.update(id, (design) => { design.environment = { ...design.environment, ...copy(environment) } })
  }

  append(id, collection, values) {
    return this.update(id, (design) => {
      design[collection] ||= []
      design[collection].push(...copy(values))
      return { design, added: values.length, total: design[collection].length }
    })
  }

  named(design, name) {
    for (const key of ['objects', 'curves', 'terrains', 'scatters', 'setPieces', 'vehicles', 'placeholders']) {
      const item = (design[key] || []).find((entry) => entry.name === name || `P_${entry.name}` === name)
      if (item) return { item, collection: key }
    }
    throw new Error(`No object or placeholder named ${name} in ${design.id}.`)
  }

  transform(id, name, transform) {
    return this.update(id, (design) => {
      const { item } = this.named(design, name)
      for (const key of ['location', 'rotation', 'scale', 'keyframes']) if (transform[key] !== undefined) item[key] = copy(transform[key])
      return { design, object: item }
    })
  }

  deleteObject(id, name) {
    return this.update(id, (design) => {
      const { item, collection } = this.named(design, name)
      design[collection] = design[collection].filter((entry) => entry !== item)
      return { design, deleted: item.name }
    })
  }

  setMaterial(id, name, material) {
    return this.update(id, (design) => {
      const { item } = this.named(design, name)
      for (const key of ['color', 'emission', 'faceColors']) if (material[key] !== undefined) item[key] = copy(material[key])
      return { design, object: item }
    })
  }

  pose(id, name, pose) {
    return this.update(id, (design) => {
      const person = (design.placeholders || []).find((item) => item.name === name || `P_${item.name}` === name)
      if (!person) throw new Error(`No placeholder named ${name}.`)
      person.poses ||= []
      person.poses = person.poses.filter((item) => Number(item.frame) !== Number(pose.frame))
      person.poses.push(copy(pose))
      person.poses.sort((a, b) => a.frame - b.frame)
      return { design, placeholder: person }
    })
  }

  move(id, name, points) {
    return this.update(id, (design) => {
      const person = (design.placeholders || []).find((item) => item.name === name || `P_${item.name}` === name)
      if (!person) throw new Error(`No placeholder named ${name}.`)
      // Static scene: the first point becomes the placeholder's one spot; paths are never animated.
      const first = copy(points[0] || {})
      if (first.location) person.location = vec(first.location)
      if (first.facing !== undefined) person.facing = Number(first.facing) || 0
      person.paths = []
      return { design, placeholder: person }
    })
  }

  scatterCrowd(id, spec) {
    const count = clamp(Number(spec.count) || 0, 0, 500)
    let seed = Number(spec.seed) || 1
    const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296)
    const area = spec.area || {}
    const people = Array.from({ length: count }, (_, index) => ({
      name: `${spec.name || 'Crowd'}_${String(index + 1).padStart(3, '0')}`,
      role: 'crowd',
      color: spec.colorRange?.length ? spec.colorRange[Math.floor(random() * spec.colorRange.length)] : spec.color,
      height: (Number(spec.height) || 1.8) * (0.88 + random() * 0.24),
      label: false,
      location: [Number(area.x || 0) + (random() - 0.5) * Number(area.width || 10), Number(area.y || 0) + (random() - 0.5) * Number(area.length || area.height || 10), 0],
      facing: random() * 360,
      pose: 'stand'
    }))
    return this.append(id, 'placeholders', people)
  }

  createCamera(id, spec) {
    return this.update(id, (design) => {
      const camera = copy(spec)
      camera.keyframes = interpolatedWaypoints(camera.keyframes, Number(camera.startFrame) || 1, Number(camera.endFrame) || 1)
      design.cameras.push(camera)
      return { design, camera }
    })
  }

  cameraPreset(id, spec) {
    const camera = cameraPreset(spec)
    return this.update(id, (design) => {
      design.cameras.push(camera)
      return { design, camera }
    })
  }

  frameSubject(id, spec) {
    return this.update(id, (design) => {
      const subject = (design.placeholders || []).find((item) => item.name.toLowerCase() === spec.subject.toLowerCase()) || (design.objects || []).find((item) => item.name.toLowerCase() === spec.subject.toLowerCase())
      if (!subject && !spec.target) throw new Error(`Frame subject ${spec.subject} is not an object or placeholder in this design.`)
      const base = vec(spec.target || subject.location)
      const isPerson = (design.placeholders || []).includes(subject)
      const target = [base[0], base[1], base[2] + (isPerson ? 1.25 * (Number(subject.height) || 1.8) / 1.8 : 0)]
      const sizes = {
        'close-up': { lens: 65, distance: 1.7 }, close: { lens: 65, distance: 1.7 },
        medium: { lens: 50, distance: 4 }, full: { lens: 40, distance: 4.2 },
        wide: { lens: 28, distance: 9 }, 'extreme-wide': { lens: 22, distance: 18 }
      }
      const size = sizes[spec.shotSize || 'wide'] || sizes.wide
      const angle = (Number(spec.angle) || 0) * Math.PI / 180
      const location = [target[0] + Math.sin(angle) * size.distance, target[1] - Math.cos(angle) * size.distance, target[2] + (Number(spec.height) || 0.35)]
      const startFrame = Number(spec.startFrame) || 1
      const endFrame = Math.max(startFrame, Number(spec.endFrame) || startFrame + 100)
      const camera = {
        name: spec.name || `Cam_${spec.shotSize || 'wide'}_${spec.subject}`,
        shotId: spec.shotId || '', beatId: spec.beatId || '', label: spec.label || '', startFrame, endFrame,
        lens: size.lens, focusObject: subject?.name || '', focusDistance: size.distance, fStop: Number(spec.fStop) || 4,
        keyframes: [{ frame: startFrame, location, lookAt: target, lens: size.lens }, { frame: endFrame, location, lookAt: target, lens: size.lens }]
      }
      design.cameras.push(camera)
      return { design, camera }
    })
  }

  setBeat(id, beat) {
    return this.update(id, (design) => {
      design.beats = design.beats.filter((item) => item.id !== beat.id)
      design.beats.push(copy(beat))
      design.beats.sort((a, b) => a.startFrame - b.startFrame)
      return design
    })
  }

  setFocus(id, cameraName, focus) {
    return this.update(id, (design) => {
      const camera = design.cameras.find((item) => item.name === cameraName)
      if (!camera) throw new Error(`No camera named ${cameraName}.`)
      Object.assign(camera, copy(focus))
      return { design, camera }
    })
  }

  writeText(id, name, content) {
    return this.update(id, (design) => {
      if (name === 'SCENE_BRIEF') design.brief = String(content)
      else {
        const block = { name, content: String(content) }
        const index = design.textBlocks.findIndex((item) => item.name === name)
        if (index >= 0) design.textBlocks[index] = block
        else design.textBlocks.push(block)
      }
      return { design, textBlock: { name, content: String(content) } }
    })
  }

  designsFor(filmId, sceneIds = null) {
    const picked = sceneIds?.length ? new Set(sceneIds) : null
    const result = {}
    for (const design of this.items.values()) if (design.filmId === filmId && (!picked || picked.has(design.sceneId))) result[design.sceneId] = copy(design)
    return result
  }

  asset(id) {
    try {
      const asset = JSON.parse(fs.readFileSync(path.join(this.assetsDir, `${id}.json`), 'utf8'))
      this.assets.set(id, asset)
      return asset
    } catch {
      return this.assets.get(id) || null
    }
  }

  saveAsset({ designId, name, description = '', objectNames = null }) {
    const design = this.get(designId)
    const picked = objectNames?.length ? new Set(objectNames) : null
    const asset = {
      id: `asset_${randomUUID().slice(0, 10)}`,
      name, description, createdAt: now(), sourceDesignId: designId,
      environment: copy(design.environment),
      objects: [], curves: [], terrains: [], scatters: [], setPieces: [], vehicles: [], placeholders: []
    }
    for (const key of ['objects', 'curves', 'terrains', 'scatters', 'setPieces', 'vehicles', 'placeholders']) asset[key] = copy((design[key] || []).filter((item) => !picked || picked.has(item.name)))
    return this.write(asset, true)
  }

  listAssets({ query = '' } = {}) {
    const needle = query.toLowerCase()
    return [...this.assets.values()].filter((asset) => !needle || `${asset.name} ${asset.description}`.toLowerCase().includes(needle)).sort((a, b) => a.name.localeCompare(b.name)).map(copy)
  }

  appendAsset(designId, assetId, { offset = [0, 0, 0], prefix = '' } = {}) {
    const asset = this.asset(assetId)
    if (!asset) throw new Error(`No Blender scene asset ${assetId}.`)
    return this.update(designId, (design) => {
      let added = 0
      design.assetUses ||= []
      if (!design.assetUses.some((use) => use.assetId === assetId && use.prefix === prefix)) design.assetUses.push({ assetId, offset: copy(offset), prefix })
      for (const key of ['objects', 'curves', 'terrains', 'scatters', 'setPieces', 'vehicles', 'placeholders']) {
        for (const original of asset[key] || []) {
          const item = copy(original)
          item.name = `${prefix}${item.name}`
          if (key === 'curves') item.points = (item.points || []).map((point) => vec(point).map((value, index) => value + Number(offset[index] || 0)))
          else if (item.location) item.location = vec(item.location).map((value, index) => value + Number(offset[index] || 0))
          if (key === 'scatters' && item.area && !Array.isArray(item.area)) {
            item.area.x = Number(item.area.x || 0) + Number(offset[0] || 0)
            item.area.y = Number(item.area.y || 0) + Number(offset[1] || 0)
          }
          design[key].push(item)
          added++
        }
      }
      return { design, added, assetId }
    })
  }
}
