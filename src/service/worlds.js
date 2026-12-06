// 3D worlds (HY-World 2.0 / WorldMirror): a picture becomes a 3D world on the person's own cloud. Everything
// sets itself up on the first generate, through the cloud's own machinery — no manual steps:
//
//  - the node pack (AHEKOT/ComfyUI_HYWorld2) is a models.json node_packs entry, so the pod's boot installs it
//    (and runs its install.py, building the gsplat fork) the first time it starts after this version; a pod
//    from an older version is replaced (wake -> freshPod's stamp check, src/main)
//  - the WorldMirror 2.0 weights (~5 GB, tencent/HY-World-2.0, not gated) are downloaded by the pack itself on
//    first use into ComfyUI's models folder, which lives on the network volume — the files being there is the
//    marker, so it happens once
//  - the render is the template resources/cloud/worlds/world_from_image.json: WorldMirror reconstructs the
//    scene as a gaussian splat, VNCCS_SavePLY saves it (iv_world_<name>_00001_gaussians.ply, kept as the debug
//    copy), IVSplatFromFile (the bundled IV Studio pack) re-reads it as ComfyUI's own SPLAT type — the pack's
//    VNCCS_SPLAT doesn't connect to the core splat nodes — and core SplatToMesh + SaveGLB turn it into the
//    mesh GLB (iv_world_mesh_<name>_00001_.glb), the artifact this service collects
//
// Records live in worlds.json beside the files, so list() survives restarts. Boot and download progress ride
// the cloud's own channels (cloud:progress, cloud:prep); the render's progress comes through onProgress.
import fs from 'node:fs'
import path from 'node:path'

const slug = (s) => String(s || 'world').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'world'

export class Worlds {
  // studio: () => Studio (its comfy client points at the cloud when Render on is the cloud).
  // wake: () => the pod up and on this version's packs (src/main's freshPod with create). stampOk: whether the
  // last pod was booted by this version (its boot installed this version's packs).
  constructor({ dataDir, resourcesDir, studio, wake = null, stampOk = () => true }) {
    this.dir = path.join(dataDir, 'worlds')
    this.template = path.join(resourcesDir, 'cloud', 'worlds', 'world_from_image.json')
    this.studio = studio
    this.wake = wake
    this.stampOk = stampOk
    fs.mkdirSync(this.dir, { recursive: true })
  }

  recordsFile = () => path.join(this.dir, 'worlds.json')
  list() {
    try {
      return JSON.parse(fs.readFileSync(this.recordsFile(), 'utf8'))
    } catch {
      return []
    }
  }
  record(w) {
    fs.writeFileSync(this.recordsFile(), JSON.stringify([w, ...this.list().filter((x) => x.id !== w.id)].slice(0, 200), null, 1))
  }

  // A world the person doesn't want any more: its record goes, and its file too when it lives in the worlds
  // folder (a file somewhere else — a path edited by hand — is left alone).
  remove(id) {
    const w = this.list().find((x) => x.id === id)
    if (!w) return this.list()
    if (w.file && path.dirname(path.resolve(w.file)) === path.resolve(this.dir)) fs.rmSync(w.file, { force: true })
    const left = this.list().filter((x) => x.id !== id)
    fs.writeFileSync(this.recordsFile(), JSON.stringify(left, null, 1))
    return left
  }

  // The template with the uploaded picture's name and the world's save name put in (the tokens sit in the JSON
  // as strings). saveName also decides the output files: SaveGLB's iv_world_mesh_<name>_00001_.glb (the mesh)
  // and VNCCS_SavePLY's iv_world_<name>_00001_gaussians.ply (the splat, kept as the fallback).
  graph({ image, name }) {
    const text = fs.readFileSync(this.template, 'utf8')
    return JSON.parse(text.replaceAll('"__IMAGE__"', JSON.stringify(image)).replaceAll('__NAME__', slug(name)))
  }

  missingNodes(graph, info) {
    return [...new Set(Object.values(graph).map((n) => n.class_type).filter((c) => !info[c]))]
  }

  // The pod answering right now, asked directly rather than through the client (whose waker would start a GPU
  // for a status check).
  async podUp() {
    const comfy = this.studio().comfy
    return fetch(`${comfy.url}/system_stats`, { headers: comfy.headers(), signal: AbortSignal.timeout(10000) })
      .then((r) => r.ok)
      .catch(() => false)
  }

  // Where the automatic setup stands: 'not-setup' (no cloud yet), 'setting-up' (the pack lands on the next pod
  // start) or 'ready'. Never wakes the GPU: with the pod off it judges from the cloud's saved model lists
  // (cloudprep's ledger, discarded when this version's packs changed) and the last pod's stamp.
  async status() {
    const studio = this.studio()
    const out = { state: 'not-setup', ready: false }
    if (!studio.comfy.ownCloud) {
      out.blocked = '3D worlds render on your own cloud (RunPod): set it up on the Cloud page and switch Render on to the cloud.'
      return out
    }
    const probe = this.graph({ image: 'x.png', name: 'x' })
    if (await this.podUp()) {
      try {
        const missing = this.missingNodes(probe, await studio.comfy.objectInfo())
        if (!missing.length) return { ...out, state: 'ready', ready: true }
        return { ...out, state: 'setting-up', note: 'This cloud GPU was started by an older Techlit Studio. Generating a world restarts it once, and the HY-World 2.0 pack installs as it boots.' }
      } catch (err) {
        return { ...out, note: err.message }
      }
    }
    const saved = studio.comfy.prep?.ledger?.().info
    if (saved && this.stampOk() && !this.missingNodes(probe, saved).length) return { ...out, state: 'ready', ready: true, note: 'Your cloud GPU is off. Generating a world starts it (a few minutes).' }
    out.state = 'setting-up'
    out.note = 'The first world sets your cloud up (one time, about 30–60 minutes): the pod installs the HY-World 2.0 pack and downloads the WorldMirror 2.0 models (about 5 GB) into your cloud storage, then the world renders. Later worlds start in minutes.'
    return out
  }

  // ComfyUI finishing a job, reported as it goes; throws unless it succeeded.
  async wait(jobId, onProgress) {
    const studio = this.studio()
    let j = null
    for (const end = Date.now() + 90 * 60e3; Date.now() < end; await new Promise((r) => setTimeout(r, 3000))) {
      j = await studio.refreshJob(jobId)
      onProgress(j)
      if (['success', 'error', 'cancelled'].includes(j.status)) break
    }
    if (j?.status !== 'success') throw new Error(j?.error || `The render ${j?.status || 'took too long'}.`)
    return j
  }

  // The finished world, copied into the worlds folder (from a cloud pod too). The GLB mesh (SaveGLB) is the
  // artifact; the splat PLY (VNCCS_SavePLY) is the fallback and debug copy. Save nodes return plain values, so
  // the history may not list them: expected holds the deterministic names their filename inputs make
  // (SaveGLB writes <prefix>_00001_.glb, SavePLY <filename>_00001_gaussians.ply; a unique name per run keeps
  // the counter at 00001). GLB candidates are tried first.
  async collect(promptId, expected = {}) {
    const studio = this.studio()
    const h = (await studio.comfy.history(promptId).catch(() => null))?.[promptId]
    const listed = []
    for (const out of Object.values(h?.outputs || {})) {
      for (const f of [...(out.gifs || []), ...(out.images || []), ...(out.videos || []), ...(out['3d'] || []), ...(out.files || [])]) {
        if (f.type !== 'input' && /\.(glb|ply)$/i.test(f.filename || '')) listed.push(f)
      }
    }
    const asFile = (filename) => ({ filename, subfolder: '', type: 'output' })
    const candidates = [
      ...listed.filter((f) => /\.glb$/i.test(f.filename)),
      ...(expected.glb ? [asFile(expected.glb)] : []),
      ...listed.filter((f) => /\.ply$/i.test(f.filename)),
      ...(expected.ply ? [asFile(expected.ply)] : [])
    ]
    for (const f of candidates) {
      const src = await studio.localCopy({ url: studio.comfy.viewUrl(f) }, path.join(this.dir, '_comfy')).catch(() => null)
      if (!src || !fs.existsSync(src)) continue
      const dest = path.join(this.dir, `${path.basename(f.filename, path.extname(f.filename))}${path.extname(src)}`)
      if (!fs.existsSync(dest)) fs.copyFileSync(src, dest)
      if (path.dirname(src) === path.join(this.dir, '_comfy')) fs.rmSync(src, { force: true })
      return dest
    }
    throw new Error('The render finished but saved no world file.')
  }

  // A picture on this PC to a world, setup included: pod up (installing the pack when the volume's boot is
  // stale), upload, queue the template, wait, bring the world home. The first run's model download is asked
  // about and reported by the cloud's own flow (cloud:prep).
  async generate({ imagePath, name, onProgress = () => {} }) {
    const studio = this.studio()
    if (!studio.comfy.ownCloud) throw new Error('3D worlds render on your own cloud (RunPod): set it up on the Cloud page and switch Render on to the cloud.')
    if (!imagePath || !fs.existsSync(imagePath)) throw new Error('That picture isn’t on this PC.')
    const title = String(name || '').trim() || path.basename(imagePath, path.extname(imagePath))
    const stamp = Date.now().toString(36)
    const saveName = `${slug(title)}_${stamp}`
    if (this.wake) await this.wake()
    const uploaded = await studio.comfy.upload(imagePath, 'iv_studio/worlds')
    const graph = this.graph({ image: uploaded, name: saveName })
    const missing = this.missingNodes(graph, await studio.comfy.objectInfo())
    if (missing.length) throw new Error(`The cloud ComfyUI doesn’t have the HY-World 2.0 nodes (${missing.join(', ')}). Its pod installs them at boot: stop the cloud GPU on the Cloud page and try again.`)
    const job = await studio.submitGraph({ kind: 'world', graph, name: title, plan: { world: { image: imagePath, name: title }, resolved: {} } })
    const world = { id: `world_${stamp}`, name: title, sourceImage: imagePath, file: null, jobId: job.id, status: 'running', createdAt: new Date().toISOString() }
    this.record(world)
    try {
      const j = await this.wait(job.id, onProgress)
      // SaveGLB writes <its prefix>_00001_.glb, VNCCS_SavePLY <its filename>_00001_gaussians.ply (see collect)
      const inputOf = (cls, key) => Object.values(graph).find((n) => n.class_type === cls)?.inputs[key]
      const ply = inputOf('VNCCS_SavePLY', 'filename')
      const glb = inputOf('SaveGLB', 'filename_prefix')
      const file = await this.collect(j.promptId, { glb: glb ? `${glb}_00001_.glb` : null, ply: ply ? `${ply}_00001_gaussians.ply` : null })
      const done = { ...world, status: 'success', file, finishedAt: new Date().toISOString() }
      this.record(done)
      return done
    } catch (err) {
      this.record({ ...world, status: 'error', error: err.message })
      throw err
    }
  }
}
