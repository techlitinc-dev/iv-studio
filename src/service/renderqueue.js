// The persistent render queue: ordinary film/saved-shot runs, upscaling, and saved Muse Director workflows.
// Director jobs can be prepared offline at a fixed workflow revision, then started together on RunPod. Progress
// is per item and overall, errors skip ahead, cancel stops after the current render, and an interrupted run can
// reconnect to jobs still on ComfyUI. Every queue ends by shutting down its own cloud GPU through onEnd.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { SPEEDS, isSpeed, speedOf } from './speed.js'
import { commitJson } from './json-store.js'
import { validateMuseWorkflow } from './museworkflows.js'

const DONE = ['success', 'error', 'cancelled']
const MODES = ['previz', 'final']
const IN_FLIGHT = ['rendering', 'finishing', 'upscaling']
// a running job whose step progress hasn't moved for this long is cancelled as stalled (the 3 h cap stays)
const STALL_MS = 20 * 60e3

export class RenderQueue {
  // studio/productions/features/savedShots: () => the app's instances. onEvent: the window's state updates.
  // onEnd: called with the final state when a run ends (done, failed or cancelled) — the app shuts the cloud
  // GPU down there, so a finished night never leaves a pod billing. file: where the night is kept (resume).
  constructor({ studio, productions, features, savedShots = null, muse = null, onEvent, onEnd = null, file = null }) {
    this.studio = studio
    this.productions = productions
    this.features = features
    this.savedShots = savedShots
    this.muse = muse
    this.onEvent = onEvent || (() => {})
    this.onEnd = onEnd
    this.file = file
    this.items = []
    this.running = false
    this.cancelled = false
    this.interrupted = false // the app closed mid-queue: resumable
    this.current = null
    this.startedAt = null
    this.finishedAt = null
    this.opts = null
    this.claimed = new Set() // shotIds being worked right now (parallel lanes)
    this.chainSource = null // chain: the last good take's file, the next shot's Continue source
    this.persistenceError = null
    this.prepared = false
    this.load()
  }

  // ---------- the night on disk ----------
  load() {
    if (!this.file) return
    try {
      const s = JSON.parse(fs.readFileSync(this.file, 'utf8'))
      if (!s?.items?.length) return
      this.items = s.items
      this.opts = s.opts || null
      this.startedAt = s.startedAt || null
      this.finishedAt = s.finishedAt || null
      this.cancelled = !!s.cancelled
      this.prepared = !!s.prepared && !s.running
      if (s.running) {
        // closed mid-night: the jobs on ComfyUI may still be going — the page offers Resume
        this.interrupted = true
        this.running = false
      }
    } catch {}
  }
  save() {
    if (!this.file) return
    try {
      commitJson(this.file, { items: this.items, opts: this.opts, startedAt: this.startedAt, finishedAt: this.finishedAt, running: this.running, cancelled: this.cancelled, prepared: this.prepared }, { revisioned: false })
      this.persistenceError = null
    } catch (error) {
      this.persistenceError = `The queue’s recovery state could not be saved: ${error.message}`
    }
  }

  // ---------- what can join ----------
  // A saved shot's latest run in its project (with at least one take on disk or in the cloud), or null.
  latestRun(projectId) {
    if (!projectId) return null
    try {
      const project = this.studio().getProject(projectId)
      const runs = (project?.jobs || [])
        .map((id) => this.studio().getJob(id))
        .filter((j) => j?.kind === 'previews' && (j.outputs || []).some((o) => o.kind === 'preview' && (o.path || o.url)))
      return runs[runs.length - 1] || null
    } catch {
      return null
    }
  }

  // The saved shots (savedshots.js) as queue items: one group, each shot rendered with the whole configuration
  // it was saved with. Only shots with a prompt can run. hasTakes lets the page's "skip filmed" toggle drop the
  // ones already rendered.
  savedItems() {
    return (this.savedShots?.().list() || []).map((s) => ({
      seqId: 'saved',
      seqTitle: 'Saved shots',
      sceneId: 'saved',
      sceneTitle: 'Saved shots',
      shotId: s.id,
      title: s.name,
      note: s.note || null,
      seconds: s.seconds || 5,
      hasTakes: !!this.latestRun(s.projectId),
      picked: 1,
      hasPrompt: s.hasPrompt,
      projectId: s.projectId || null,
      status: 'waiting',
      progress: null,
      error: null
    }))
  }

  // The saved shots with takes, for the upscale queue: each shot's latest run, its takes, and the take to
  // upscale — the ranking's best, else take 1 (the page's take chips override per shot). One common enhance
  // setup (opts.enhance) upscales them all. For a film or project, its storyboard shots with takes join the
  // same way (the shot's picked take first).
  upscaleItems(kind = 'saved', id = null) {
    if (kind === 'feature' || kind === 'project') {
      const items = []
      for (const seq of this.sequencesOf(kind, id)) {
        const p = this.productions().get(seq.id)
        for (const sc of p.scenes || []) {
          ;(sc.shots || []).forEach((sh, i) => {
            if (sh.cut || !String(sh.prompt || '').trim() || !sh.projectId) return
            const st = this.productions().shotState(sh)
            const takes = (st.candidates || []).map((c) => c.n)
            items.push({
              seqId: seq.id,
              seqTitle: seq.title,
              sceneId: sc.id,
              sceneTitle: sc.location || sc.heading || 'Scene',
              shotId: sh.id,
              title: `${sc.location || sc.heading || 'Scene'} · shot ${i + 1}`,
              note: null,
              seconds: sh.seconds || 5,
              hasTakes: takes.length > 0,
              projectId: sh.projectId,
              sourceJobId: st.previewsJob || null,
              takes,
              bestTake: null,
              take: st.picked || 1,
              picked: st.picked || 1,
              hasPrompt: takes.length > 0,
              status: 'waiting',
              progress: null,
              error: null
            })
          })
        }
      }
      return items
    }
    const items = []
    for (const s of this.savedShots?.().list() || []) {
      const run = this.latestRun(s.projectId)
      const takes = run ? run.outputs.filter((o) => o.kind === 'preview' && (o.path || o.url)).map((o) => o.candidate) : []
      const take = run?.ranking?.takes?.find((t) => t.best)?.candidate ?? 1
      items.push({
        seqId: 'saved',
        seqTitle: 'Saved shots',
        sceneId: 'saved',
        sceneTitle: 'Saved shots',
        shotId: s.id,
        title: s.name,
        note: s.note || null,
        seconds: s.seconds || 5,
        hasTakes: !!run,
        projectId: s.projectId || null,
        sourceJobId: run?.id || null,
        takes,
        bestTake: run?.ranking?.takes?.find((t) => t.best)?.candidate ?? null,
        take,
        picked: take,
        hasPrompt: !!run,
        status: 'waiting',
        progress: null,
        error: null
      })
    }
    return items
  }

  // What the queue renders: a feature film's sequences, or one project (a short film) on its own.
  sequencesOf(kind, id) {
    if (kind === 'project') {
      const p = this.productions().get(id)
      return [{ id, title: p.name || 'Project', order: 1 }]
    }
    const f = this.features().get(id)
    return [...f.sequences].sort((a, b) => (a.order || 0) - (b.order || 0))
  }

  // The shots that can join, grouped for the page by scene. mode 'previz': shots with a prompt and no takes yet
  // (a failed hunt counts as none, so the night retries it). mode 'final': every shot with a prompt that isn't
  // finished — hasTakes marks the ones that go straight to the finish. retakes: shots with takes join too and
  // are hunted again (the storyboard's "Film again"). A one-take shot (continues) joins when the shot before it
  // has a take or is itself in the queue ahead of it.
  // kind 'upscale' with a film id: which kind of film it is (a feature's, else a project's).
  upscaleFilmKind(id) {
    try {
      this.features().get(id)
      return 'feature'
    } catch {
      return 'project'
    }
  }

  museItems(id, scope = 'shot') {
    const film = this.productions().get(id)
    if (scope === 'scene') {
      return film.scenes.filter((scene) => scene.shots?.length).map((scene) => ({
        seqId: id,
        filmId: id,
        seqTitle: film.name,
        sceneId: scene.id,
        sceneTitle: scene.heading || scene.location || 'Scene',
        shotId: `scene:${scene.id}`,
        title: scene.heading || scene.location || 'Scene',
        seconds: scene.shots.reduce((sum, shot) => sum + (Number(shot.seconds) || 0), 0),
        workflowScope: 'scene',
        projectId: null,
        status: 'waiting',
        progress: null,
        error: null
      }))
    }
    return film.scenes.flatMap((scene) => scene.shots.filter((shot) => !shot.cut).map((shot, index) => ({
      seqId: id,
      filmId: id,
      seqTitle: film.name,
      sceneId: scene.id,
      sceneTitle: scene.heading || scene.location || 'Scene',
      shotId: shot.id,
      title: `${scene.heading || scene.location || 'Scene'} · shot ${index + 1}`,
      seconds: Number(shot.seconds) || 5,
      workflowScope: 'shot',
      projectId: shot.projectId || null,
      status: 'waiting',
      progress: null,
      error: null
    })))
  }

  async prepareMuse({ filmId, scope = 'shot', sceneIds = null, shotIds = null }) {
    if (this.running) throw new Error('The queue is already running.')
    const scenes = sceneIds?.length ? new Set(sceneIds) : null
    const shots = shotIds?.length ? new Set(shotIds) : null
    const fresh = this.museItems(filmId, scope === 'scene' ? 'scene' : 'shot').filter((item) => (!scenes || scenes.has(item.sceneId)) && (!shots || shots.has(item.shotId)))
    if (!fresh.length) throw new Error('No Director workflows match that selection.')
    for (const item of fresh) {
      const graph = await this.muse().get({ filmId, sceneId: item.sceneId, shotId: item.workflowScope === 'shot' ? item.shotId : null })
      const checked = validateMuseWorkflow(graph)
      if (checked.issues.length) throw new Error(`${item.title}: ${checked.issues.join(' ')}`)
      item.workflowRevision = graph.revision || 1
      item.seconds = checked.seconds || item.seconds
    }
    const previous = this.prepared && this.opts?.kind === 'muse' ? this.items : []
    const existing = new Set(previous.map((item) => `${item.filmId}:${item.shotId}`))
    const items = [...previous, ...fresh.filter((item) => !existing.has(`${item.filmId}:${item.shotId}`))]
    const films = new Set(items.map((item) => item.filmId))
    const scopes = new Set(items.map((item) => item.workflowScope))
    this.items = items
    this.opts = { kind: 'muse', id: films.size === 1 ? filmId : null, mode: 'previz', scope: scopes.size === 1 ? scope : 'mixed', parallel: 1 }
    this.running = false
    this.cancelled = false
    this.interrupted = false
    this.prepared = true
    this.current = null
    this.startedAt = null
    this.finishedAt = null
    this.claimed = new Set()
    this.emit()
    return this.state()
  }

  async startPrepared() {
    if (this.running) throw new Error('The queue is already running.')
    if (!this.prepared || !this.items.length || this.opts?.kind !== 'muse') throw new Error('No prepared Director queue.')
    this.prepared = false
    this.cancelled = false
    this.interrupted = false
    this.running = true
    this.startedAt = new Date().toISOString()
    this.finishedAt = null
    this.claimed = new Set()
    this.emit()
    this.loop().catch(() => {})
    return this.state()
  }

  pending(kind, id, mode = 'previz', retakes = false) {
    if (kind === 'saved') return this.savedItems().filter((i) => i.hasPrompt)
    if (kind === 'upscale') return this.upscaleItems(id ? this.upscaleFilmKind(id) : 'saved', id).filter((i) => i.hasTakes)
    const items = []
    for (const seq of this.sequencesOf(kind, id)) {
      const p = this.productions().get(seq.id)
      const stateOf = (sh) => (sh?.projectId ? this.productions().shotState(sh) : { status: String(sh?.prompt || '').trim() ? 'ready' : 'draft' })
      for (const sc of p.scenes || []) {
        ;(sc.shots || []).forEach((sh, i) => {
          if (sh.cut || !String(sh.prompt || '').trim()) return
          const st = stateOf(sh)
          if (['speaking', 'queued', 'rendering', 'finishing'].includes(st.status)) return
          const hasTakes = (st.candidates || []).length > 0
          if (st.status === 'finished' && !retakes) return
          if (mode === 'previz' && hasTakes && !retakes) return
          const prev = sc.shots[i - 1]
          if (sh.continues) {
            const pst = prev ? stateOf(prev) : null
            const prevOk = pst && (['pick', 'finished', 'finishing'].includes(pst.status) || items.some((x) => x.shotId === prev.id))
            if (!prevOk) return
          }
          items.push({
            seqId: seq.id,
            seqTitle: seq.title,
            sceneId: sc.id,
            sceneTitle: sc.location || sc.heading || 'Scene',
            shotId: sh.id,
            title: `${sc.location || sc.heading || 'Scene'} · shot ${i + 1}`,
            seconds: sh.seconds || 5,
            hasTakes,
            picked: st.picked || 1,
            projectId: sh.projectId || null,
            status: 'waiting',
            progress: null,
            error: null
          })
        })
      }
    }
    return items
  }

  // Every scene and every shot of the film, for the page's picker: queueable marks the shots the current mode
  // can render (pending()); the rest are shown with their status — finished, has takes, no prompt, cut, in flight.
  board(kind, id, mode = 'previz', retakes = false) {
    if (kind === 'saved') return this.savedItems().map((i) => ({ ...i, queueable: i.hasPrompt }))
    if (kind === 'upscale') return this.upscaleItems(id ? this.upscaleFilmKind(id) : 'saved', id).map((i) => ({ ...i, queueable: i.hasTakes }))
    const queueable = new Set(this.pending(kind, id, mode, retakes).map((i) => i.shotId))
    const items = []
    for (const seq of this.sequencesOf(kind, id)) {
      const p = this.productions().get(seq.id)
      const stateOf = (sh) => (sh?.projectId ? this.productions().shotState(sh) : { status: String(sh?.prompt || '').trim() ? 'ready' : 'draft' })
      for (const sc of p.scenes || []) {
        ;(sc.shots || []).forEach((sh, i) => {
          const st = stateOf(sh)
          items.push({
            seqId: seq.id,
            seqTitle: seq.title,
            sceneId: sc.id,
            sceneTitle: sc.location || sc.heading || 'Scene',
            shotId: sh.id,
            title: `${sc.location || sc.heading || 'Scene'} · shot ${i + 1}`,
            seconds: sh.seconds || 5,
            hasTakes: (st.candidates || []).length > 0,
            picked: st.picked || 1,
            status: sh.cut ? 'cut' : st.status,
            hasPrompt: !!String(sh.prompt || '').trim(),
            queueable: queueable.has(sh.id)
          })
        })
      }
    }
    return items
  }

  state() {
    const done = this.items.filter((i) => i.status === 'done').length
    const failed = this.items.filter((i) => i.status === 'error').length
    return {
      running: this.running,
      prepared: this.prepared && !this.running,
      cancelled: this.cancelled,
      interrupted: this.interrupted,
      persistenceError: this.persistenceError,
      canResume: this.interrupted && this.items.some((i) => i.status === 'waiting' || (IN_FLIGHT.includes(i.status) && i.jobId)),
      startedAt: this.startedAt,
      finishedAt: this.finishedAt,
      opts: this.opts,
      total: this.items.length,
      done,
      failed,
      current: this.current ? this.current.shotId : null,
      items: this.items
    }
  }
  emit() {
    this.save()
    this.onEvent(this.state())
  }

  // Start the night. mode: 'previz' (takes) or 'final' (takes for new shots, then finish; filmed shots finish
  // at once). retakes: filmed shots are hunted again instead of finishing their old takes. shotIds: the page's
  // selection (all pending shots when omitted). takes: 1-3 takes a shot. speed: a speed preset (speed.js) —
  // saved on the film's sequences, so takes and finishes render at it.
  // kind 'saved': the person's saved shots (savedshots.js), each rendered with its own saved configuration
  // (its takes, size, steps, LoRAs, camera, enhancer toggle); speed is only the finish's fallback preset.
  // chain: each saved shot after the first continues the previous shot's take. skipFilmed is the page's own
  // filter (it sends only the shots to render). parallel: 1-3 shots at once (saved/upscale; a chain is one lane).
  // kind 'upscale': the saved shots' takes, upscaled with one common setup (enhance: engine seedvr2 with a
  // resolution and detail, dlss with a scale, strength and style, or faces with a strength); takePicks:
  // { shotId: candidate } — the director's own pick per shot, over the ranking's best.
  async start({ kind = 'feature', id, mode = 'previz', retakes = false, shotIds = null, takes = 2, speed = 'balanced', enhance = null, takePicks = null, parallel = 1, chain = false }) {
    if (this.running) throw new Error('The queue is already running.')
    if (!MODES.includes(mode)) throw new Error(`Unknown mode "${mode}".`)
    if (!isSpeed(speed)) throw new Error(`Unknown quality "${speed}".`)
    const wanted = shotIds?.length ? new Set(shotIds) : null
    const items = this.pending(kind, id, mode, retakes).filter((i) => !wanted || wanted.has(i.shotId))
    if (!items.length) throw new Error(wanted ? 'Pick at least one shot.' : kind === 'saved' ? 'No saved shots with a prompt yet — save shots in Create first.' : kind === 'upscale' ? 'No shots with takes yet — render them first (Previz or Final mode).' : 'Nothing to render: every shot with a prompt is already filmed.')
    if (kind === 'feature' || kind === 'project') for (const seq of this.sequencesOf(kind, id)) this.productions().patch(seq.id, (q) => (q.settings = { ...(q.settings || {}), speed }))
    this.items = items
    this.opts = { kind, id, mode, retakes: !!retakes, takes: Math.min(3, Math.max(1, Math.round(takes))), speed }
    if (kind === 'upscale') {
      const e = enhance || {}
      this.opts.enhance =
        e.engine === 'dlss'
          ? { engine: 'dlss', scale: [1, 2].includes(Number(e.scale)) ? Number(e.scale) : 2, strength: e.strength ?? null, style: e.style ?? null }
          : e.engine === 'faces'
            ? { engine: 'faces', strength: Math.min(0.6, Math.max(0.2, Number(e.strength) || 0.4)) }
            : { engine: 'seedvr2', resolution: [1080, 1440, 2160].includes(Number(e.resolution)) ? Number(e.resolution) : 1080, detail: Math.min(1, Math.max(0, Number(e.detail) || 0)) }
      const picks = {}
      for (const [shotId, c] of Object.entries(takePicks || {})) if (items.some((i) => i.shotId === shotId) && Number.isInteger(Number(c)) && Number(c) >= 1) picks[shotId] = Number(c)
      this.opts.takePicks = picks
    }
    if (kind === 'saved') this.opts.chain = !!chain
    // storyboard shots can depend on the shot before them (continues), and a chain is a sequence by definition:
    // both run single file
    this.opts.parallel = kind === 'saved' || kind === 'upscale' ? (this.opts.chain ? 1 : Math.min(3, Math.max(1, Math.round(parallel) || 1))) : 1
    this.prepared = false
    this.running = true
    this.cancelled = false
    this.interrupted = false
    this.current = null
    this.claimed = new Set()
    this.chainSource = null
    this.startedAt = new Date().toISOString()
    this.finishedAt = null
    this.emit()
    this.loop().catch(() => {})
    return this.state()
  }

  // The app closed mid-night and is back: follow the jobs still on ComfyUI and run what's left.
  async resume() {
    if (this.running) throw new Error('The queue is already running.')
    if (!this.interrupted) throw new Error('Nothing to resume.')
    if (!this.opts) throw new Error('The interrupted queue is gone.')
    this.interrupted = false
    this.cancelled = false
    this.running = true
    this.claimed = new Set()
    this.emit()
    this.loop().catch(() => {})
    return this.state()
  }

  // Only the failures, again, with the same setup as the run they failed in.
  async retry() {
    if (this.running) throw new Error('The queue is already running.')
    const failed = this.items.filter((i) => i.status === 'error')
    if (!failed.length) throw new Error('Nothing failed to retry.')
    for (const i of failed) {
      i.status = 'waiting'
      i.error = null
      i.progress = null
      i.jobId = null
    }
    this.interrupted = false
    this.cancelled = false
    this.running = true
    this.finishedAt = null
    this.claimed = new Set()
    this.emit()
    this.loop().catch(() => {})
    return this.state()
  }

  async loop() {
    const lanes = Math.max(1, Math.min(3, this.opts?.parallel || 1))
    await Promise.all(Array.from({ length: lanes }, () => this.work()))
    for (const item of this.items) if (this.cancelled && !['done', 'error', 'cancelled'].includes(item.status)) item.status = 'cancelled'
    this.running = false
    this.prepared = false
    this.current = null
    this.finishedAt = new Date().toISOString()
    this.emit()
    // the night is over, however it ended: the app shuts the cloud GPU down (main's onEnd)
    try {
      Promise.resolve(this.onEnd?.(this.state())).catch(() => {})
    } catch {}
  }

  // One lane: claim the next waiting shot (or, after a resume, one whose job is still on ComfyUI) and run it.
  async work() {
    for (;;) {
      if (this.cancelled) return
      const item = this.items.find((i) => !this.claimed.has(i.shotId) && (i.status === 'waiting' || (IN_FLIGHT.includes(i.status) && i.jobId)))
      if (!item) return
      this.claimed.add(item.shotId)
      this.current = item
      this.emit()
      try {
        await this.runItem(item)
        item.status = this.cancelled ? 'cancelled' : 'done'
      } catch (err) {
        item.status = this.cancelled ? 'cancelled' : 'error'
        item.error = err.message
      }
      item.progress = null
      item.jobId = null
      if (this.current === item) this.current = this.items.find((i) => this.claimed.has(i.shotId) && IN_FLIGHT.includes(i.status)) || null
      this.emit()
    }
  }

  // One shot, from its first job to its last. A shot picked up after a restart (in flight, with a job id) is
  // followed where it is, then gets its remaining steps.
  async runItem(item) {
    const o = this.opts
    if (IN_FLIGHT.includes(item.status) && item.jobId) {
      const was = item.status
      await this.wait(item.jobId, item)
      if (was === 'rendering' && o.mode === 'final' && o.kind !== 'upscale' && !this.cancelled) await this.finishStep(item)
      return
    }
    if (o.kind === 'muse') {
      const job = await this.muse().run(
        { filmId: item.filmId || o.id, sceneId: item.sceneId, shotId: item.workflowScope === 'shot' ? item.shotId : null },
        this.studio(),
        { expectedRevision: item.workflowRevision }
      )
      item.status = 'rendering'
      item.projectId = job.projectId || item.projectId
      item.jobId = job.id
      this.emit()
      await this.wait(job.id, item)
      return
    }
    if (o.kind === 'upscale') {
      const take = o.takePicks?.[item.shotId] ?? item.take
      const job = await this.studio().enhanceFinal({ jobId: item.sourceJobId, candidate: take, ...o.enhance })
      item.status = 'upscaling'
      item.jobId = job.id
      this.emit()
      await this.wait(job.id, item)
      return
    }
    if (o.kind === 'saved') {
      const saved = this.savedShots().get(item.shotId)
      const form = { ...(saved.form || {}) }
      // chain: this shot continues the previous shot's take (the first shot, or after a failure, starts fresh)
      if (o.chain && this.chainSource) {
        form.mode = 'continue'
        form.continueFull = true // a Create continue: hunts its takes and gets the full finish
        form.media = [{ kind: 'video', file: this.chainSource }]
      }
      const job = await this.studio().generatePreviews({ ...form, projectId: saved.projectId || undefined, projectName: saved.name })
      item.status = 'rendering'
      item.jobId = job.id
      if (!saved.projectId) {
        const projectId = job.projectId || this.studio().getJob(job.id)?.projectId
        if (projectId) this.savedShots().setProject(item.shotId, projectId)
      }
      this.emit()
      const done = await this.wait(job.id, item)
      // the next shot continues this one's first take (the take a final mode finishes)
      if (o.chain) {
        const take = (done?.outputs || []).find((x) => x.kind === 'preview' && x.candidate === 1) || (done?.outputs || []).find((x) => x.kind === 'preview')
        if (take) this.chainSource = await this.chainFile(take)
      }
      if (o.mode === 'final' && !this.cancelled) await this.finishStep(item, speedOf(form) || o.speed)
      return
    }
    // a film's storyboard shot, through the film's own flow
    if (o.mode === 'final' && item.hasTakes && !o.retakes) {
      await this.finishStep(item)
      return
    }
    item.status = 'rendering'
    this.emit()
    const [job] = await this.productions().filmShots(item.seqId, [item.shotId], { previews: o.takes })
    item.jobId = job.id
    this.emit()
    await this.wait(job.id, item)
    if (o.mode === 'final' && !this.cancelled) await this.finishStep(item)
  }

  // The finish of the take the shot picked (storyboard) or take 1 (saved), as its own job, followed to the end.
  async finishStep(item, fallbackSpeed = null) {
    item.status = 'finishing'
    this.emit()
    const fin =
      this.opts.kind === 'saved'
        ? await this.studio().finishCandidate({ jobId: item.jobId, candidate: 1, fallbackSpeed: fallbackSpeed || this.opts.speed })
        : await this.productions().finish(item.seqId, item.shotId, item.picked || 1, {})
    item.jobId = fin.id
    this.emit()
    await this.wait(fin.id, item)
  }

  // A take's file for the next chained shot: its local path, or brought home from the cloud first.
  async chainFile(take) {
    if (take.path && fs.existsSync(take.path)) return take.path
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-chain-'))
    return this.studio().localCopy(take, dir)
  }

  // One job to its end, with live step progress; cancel stops the render on ComfyUI too. A job whose progress
  // stops advancing for STALL_MS after having advanced is cancelled as stalled, so the night moves on.
  async wait(jobId, item) {
    let last = { v: null, at: Date.now() }
    for (const end = Date.now() + 3 * 60 * 60e3; Date.now() < end; await new Promise((r) => setTimeout(r, 3000))) {
      if (this.cancelled) {
        await this.studio().cancelJob(jobId).catch(() => {})
        throw new Error('Cancelled.')
      }
      const j = await this.studio().refreshJob(jobId)
      item.progress = j.progress || null
      const v = j.progress ? `${j.progress.value}/${j.progress.max}` : null
      if (v !== last.v) last = { v, at: Date.now() }
      else if (v !== null && j.status === 'running' && Date.now() - last.at > STALL_MS) {
        await this.studio().cancelJob(jobId).catch(() => {})
        throw new Error('The render stalled — no progress for 20 minutes — so it was cancelled. Retry it from the queue page.')
      }
      this.emit()
      if (DONE.includes(j.status)) {
        if (j.status !== 'success') throw new Error(j.error || `The render ${j.status}.`)
        return j
      }
    }
    throw new Error('The render took too long.')
  }

  cancel() {
    this.cancelled = true
    this.emit()
    return this.state()
  }
}

// What the night costs, before it starts: hunts × the preset's hunt estimate, plus a finish per shot in final
// mode (speed.js's measured numbers). Shots that already have takes skip the hunt.
export function estimate(items, speed, mode = 'previz') {
  const e = SPEEDS[speed]?.estimate || SPEEDS.balanced.estimate
  const hunts = items.filter((i) => !i.hasTakes).length
  const finishes = mode === 'final' ? items.length : 0
  return { seconds: hunts * e.hunt + finishes * e.finish, hunts, finishes }
}
