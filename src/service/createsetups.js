// The per-film store of Create setups (Tushar's plan): the Create page's full setup, saved against a film's
// scene and shot, approved when the person says the parameters are final, and replayed overnight. Approval is
// a gate: a film shot renders only from an approved setup, and the Director Muse workflow is built from the
// approved snapshot, never a draft. Files: dataDir/create-setups/<filmId>.json, so film export/import and
// deletion stay simple and Incognito keeps its own.
import fs from 'node:fs'
import path from 'node:path'
import { cleanForm } from './createmem.js'

// The identity of a setup: the cleaned form as a string. Two forms with the same key render identically, so
// an approved setup is 'stale' the moment the live form's key differs.
export const setupKey = (form) => JSON.stringify(cleanForm(form))

// A stored Create form → the request generatePreviews takes (mirrors the request memo in Create.jsx):
// media entries become { kind, file } (a previs upload keeps its flag, so renders and prompts know it leads
// the video references), Continue shots carry on to the full finish, and passing details (project ids, probed
// tiles) stay out.
export function requestOfForm(form, { lookBrief = null } = {}) {
  const { projectId, projectName, voiceItem, ...r } = JSON.parse(JSON.stringify(form || {}))
  const request = {
    ...r,
    character: r.character ?? 'none',
    media: (r.media || [])
      .filter((m) => m?.path || m?.file)
      .map((m) => ({ kind: m.kind, file: m.path || m.file, ...(m.softMouth ? { softMouth: true } : {}), ...(m.previs ? { previs: true } : {}), ...(m.role ? { role: m.role } : {}), ...(m.roleHint ? { roleHint: m.roleHint } : {}), ...(m.lookdev ? { lookdev: m.lookdev } : {}) })),
    voiceLine: typeof r.voiceLine === 'object' ? r.voiceLine?.path || r.voiceLine?.file || null : r.voiceLine || null,
    ...(lookBrief ? { lookBrief } : {})
  }
  if (request.mode === 'continue' && request.engine !== 'seedance') request.continueFull = true
  return request
}

// A stored Create form → the storyBuilderRefs shape museworkflows.js consumes when it builds a Director
// workflow from an approved setup: media in the form's own order, numbered <Picture 1..n>, <Video 1..n>,
// <Audio 1..n> exactly as the prompt written for Create numbers them. Roles are unknown here (the prompt's
// tags carry the meaning); a previs upload is named.
export function refsOfForm(form) {
  const media = (form?.media || []).filter((m) => m?.path || m?.file)
  const pics = []
  const vids = []
  const auds = []
  for (const m of media) {
    const file = m.path || m.file
    if (m.kind === 'picture') pics.push({ file, tag: `<Picture ${pics.length + 1}>`, ...(m.roleHint ? { roleHint: m.roleHint } : {}), ...(m.role ? { role: m.role } : {}) })
    else if (m.kind === 'video') vids.push({ file, tag: `<Video ${vids.length + 1}>`, role: m.previs ? 'previs' : 'guidance', ...(m.roleHint ? { roleHint: m.roleHint } : {}) })
    else if (m.kind === 'audio') auds.push({ file, tag: `<Audio ${auds.length + 1}>` })
  }
  return { pictures: pics, videos: vids, audios: auds, people: [], media }
}

export class CreateSetups {
  // hasTakes: (shot) => whether the shot already has preview takes (main wires it to the shot's project jobs).
  // render: ({ filmId, shotId, request }) => the FINISHED job (main renders and waits). onNight: progress
  // events for the window. None of them touch the disk store, so tests stand them in freely.
  constructor({ dataDir, hasTakes = () => false, render = null, onNight = () => {}, briefOf = null }) {
    this.dir = path.join(dataDir, 'create-setups')
    this.hasTakes = hasTakes
    this.render = render
    this.onNight = onNight
    this.briefOf = briefOf
    this.nightRun = null
  }

  file = (filmId) => path.join(this.dir, `${filmId}.json`)
  read(filmId) {
    try {
      const d = JSON.parse(fs.readFileSync(this.file(filmId), 'utf8'))
      return { scenes: d.scenes || {}, shots: d.shots || {} }
    } catch {
      return { scenes: {}, shots: {} }
    }
  }
  write(filmId, data) {
    fs.mkdirSync(this.dir, { recursive: true })
    const tmp = `${this.file(filmId)}.${process.pid}.tmp`
    fs.writeFileSync(tmp, JSON.stringify(data, null, 2))
    fs.renameSync(tmp, this.file(filmId))
  }
  get(filmId) {
    return this.read(filmId)
  }

  // A scene default the shot setups inherit until the shot is approved on its own. Changing the form drops
  // the scene's approval until it is approved again; saving the same form keeps it.
  saveScene(filmId, sceneId, form) {
    const d = this.read(filmId)
    const prev = d.scenes[sceneId]
    const clean = cleanForm(form)
    const key = JSON.stringify(clean)
    const same = prev?.runKey === key
    d.scenes[sceneId] = {
      form: clean,
      savedAt: new Date().toISOString(),
      approved: same ? !!prev.approved : false,
      ...(same && prev.approvedAt ? { approvedAt: prev.approvedAt } : {}),
      ...(same && prev.runKey ? { runKey: prev.runKey } : {}),
      ...(prev?.version ? { version: prev.version } : {})
    }
    this.write(filmId, d)
    return d.scenes[sceneId]
  }

  // Approving a scene default lets every shot in the scene that has no setup of its own render overnight.
  approveScene(filmId, sceneId, form = null) {
    const d = this.read(filmId)
    const prev = d.scenes[sceneId]
    const clean = cleanForm(form || prev?.form || {})
    d.scenes[sceneId] = {
      form: clean,
      savedAt: prev?.savedAt || new Date().toISOString(),
      approved: true,
      approvedAt: new Date().toISOString(),
      runKey: JSON.stringify(clean),
      version: (prev?.version || 0) + 1
    }
    this.write(filmId, d)
    return d.scenes[sceneId]
  }

  unapproveScene(filmId, sceneId) {
    const d = this.read(filmId)
    if (d.scenes[sceneId]) {
      d.scenes[sceneId] = { ...d.scenes[sceneId], approved: false, unapprovedAt: new Date().toISOString() }
      this.write(filmId, d)
    }
    return d.scenes[sceneId] || null
  }

  // The approval: the cleaned form, its key, a version. This snapshot — not the live form — is what renders
  // and what the Director workflow is built from.
  approve(filmId, sceneId, shotId, form) {
    const d = this.read(filmId)
    const prev = d.shots[shotId]
    const clean = cleanForm(form)
    const lookBrief = this.briefOf ? this.briefOf(clean) : clean.lookBrief || null
    d.shots[shotId] = {
      sceneId,
      form: clean,
      ...(lookBrief ? { lookBrief } : {}),
      approved: true,
      approvedAt: new Date().toISOString(),
      runKey: setupKey(form),
      version: (prev?.version || 0) + 1
    }
    this.write(filmId, d)
    return d.shots[shotId]
  }

  unapprove(filmId, shotId) {
    const d = this.read(filmId)
    if (d.shots[shotId]) {
      d.shots[shotId] = { ...d.shots[shotId], approved: false, unapprovedAt: new Date().toISOString() }
      this.write(filmId, d)
    }
    return d.shots[shotId] || null
  }

  // The shot's own entry, else the scene default it inherits (marked inherited).
  setupFor(filmId, sceneId, shotId) {
    const d = this.read(filmId)
    const shot = d.shots[shotId]
    if (shot) return { ...shot, inherited: false }
    const scene = d.scenes[sceneId]
    if (scene) return { ...scene, approved: !!scene.approved, inherited: true }
    return null
  }

  // The approved snapshot a render or a Director workflow build may use, or null while unapproved/draft.
  // A shot with its own entry uses only that entry; a shot without one inherits an approved scene default.
  approvedFor(filmId, sceneId, shotId) {
    const d = this.read(filmId)
    const shot = d.shots[shotId]
    if (shot) return shot.approved ? { ...shot, inherited: false } : null
    const scene = d.scenes[sceneId]
    return scene?.approved ? { ...scene, sceneId, shotId, inherited: true } : null
  }

  // The Create gate: 'approved' (the live form matches the approved snapshot), 'stale' (approved before, the
  // form moved on), or 'draft' (never approved).
  gate(filmId, sceneId, shotId, form) {
    const shot = this.read(filmId).shots[shotId]
    if (!shot?.approved) return 'draft'
    return shot.runKey === setupKey(form) ? 'approved' : 'stale'
  }

  // What an overnight run would do, for the confirmation dialog and the run itself: every shot of the film
  // (optionally one act) with its approval state and whether takes exist.
  night(filmId, film, { actId = null } = {}) {
    const d = this.read(filmId)
    const acts = new Map((film?.acts || []).map((a) => [a.id, a.title]))
    const shots = (film?.scenes || []).filter((sc) => !actId || sc.actId === actId).flatMap((sc) => (sc.shots || []).map((sh) => ({ sc, sh })))
    return shots.map(({ sc, sh }) => {
      const own = d.shots[sh.id]
      const entry = own || d.scenes[sc.id]
      const approved = own ? !!own.approved : !!entry?.approved
      const takes = this.hasTakes(sh)
      return {
        shotId: sh.id,
        sceneId: sc.id,
        actId: sc.actId || null,
        actTitle: acts.get(sc.actId) || null,
        inherited: !own && approved,
        version: entry?.version || null,
        title: `${sc.heading || sc.location || 'Scene'} · ${sh.action?.slice(0, 40) || sh.id}`,
        approved,
        takes,
        runnable: approved && !takes,
        skipReason: !approved ? 'not approved' : takes ? 'already has takes' : null,
        approvedAt: entry?.approvedAt || null
      }
    })
  }

  // The overnight batch: every runnable shot, one at a time (the GPU is shared), errors skip ahead so one
  // bad shot never holds the night. Re-reads each entry just before rendering: an approval withdrawn
  // mid-run is honoured. Cancel stops after the current shot.
  async runNight(filmId, film, { actId = null, shotIds = null } = {}) {
    if (this.nightRun) throw new Error('An overnight run is already going.')
    const wanted = shotIds?.length ? new Set(shotIds) : null
    const list = this.night(filmId, film, { actId }).filter((i) => i.runnable && (!wanted || wanted.has(i.shotId)))
    if (!list.length) throw new Error('Nothing to render overnight: approve some shot setups first.')
    const run = { cancel: false, done: 0 }
    this.nightRun = run
    this.onNight({ state: 'started', count: list.length })
    const results = []
    try {
      for (const item of list) {
        if (run.cancel) break
        const entry = this.approvedFor(filmId, item.sceneId, item.shotId)
        if (!entry) {
          results.push({ ...item, status: 'skipped', error: 'the approval was withdrawn' })
          continue
        }
        this.onNight({ state: 'rendering', shotId: item.shotId, title: item.title, done: run.done, count: list.length })
        try {
          const job = await this.render({ filmId, shotId: item.shotId, request: requestOfForm(entry.form, { lookBrief: entry.lookBrief || null }) })
          results.push({ ...item, status: job.status === 'success' ? 'rendered' : 'error', error: job.status === 'success' ? null : job.error || `ended ${job.status}` })
        } catch (err) {
          results.push({ ...item, status: 'error', error: err.message })
        }
        run.done++
        this.onNight({ state: 'progress', done: run.done, count: list.length })
      }
    } finally {
      this.nightRun = null
      this.onNight({ state: run.cancel ? 'cancelled' : 'done', results })
    }
    return { cancelled: run.cancel, results }
  }

  cancelNight() {
    if (this.nightRun) this.nightRun.cancel = true
  }
}
