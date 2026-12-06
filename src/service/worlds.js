// 3D worlds (HY-World 2.0 / WorldMirror): a picture becomes a 3D world on the person's own cloud, in two steps:
//
//  1. the location's detailed picture is repainted as a clean greybox previz render (MiniMax H3 Image's edit on
//     the same cloud, previzGraph below). WorldMirror reconstructs simple matte geometry well and photographic
//     detail badly — textures, signs and clutter come back as melted noise — so the picture is first turned into
//     the flat-color look the reconstruction wants (the style pass tutorial-3d.md recommends, done automatically)
//  2. the previz picture goes through the template resources/cloud/worlds/world_from_image.json: WorldMirror
//     reconstructs the scene as a gaussian splat, VNCCS_SavePLY saves it (iv_world_<name>_00001_gaussians.ply,
//     kept as the debug copy), IVSplatFromFile (the bundled IV Studio pack) re-reads it as ComfyUI's own SPLAT
//     type — the pack's VNCCS_SPLAT doesn't connect to the core splat nodes — and core SplatToMesh + SaveGLB
//     turn it into the mesh GLB (iv_world_mesh_<name>_00001_.glb), the artifact this service collects
//
// Everything sets itself up on the first generate, through the cloud's own machinery — no manual steps:
//
//  - the node pack (AHEKOT/ComfyUI_HYWorld2) is a models.json node_packs entry, so the pod's boot installs it
//    (and runs its install.py, building the gsplat fork) the first time it starts after this version; a pod
//    from an older version is replaced (wake -> freshPod's stamp check, src/main)
//  - the WorldMirror 2.0 weights (~5 GB, tencent/HY-World-2.0, not gated) are downloaded by the pack itself on
//    first use into ComfyUI's models folder, which lives on the network volume — the files being there is the
//    marker, so it happens once
//  - MiniMax H3 Image (step 1) is a models.json catalog family, so its checkpoint and VAE are downloaded the
//    first time the previz step names them, the cloud's usual flow; its Qwen3-VL 32B text encoder is H3 video's
//    own, already on the volume wherever H3 renders
//
// Records live in worlds.json beside the files, so list() survives restarts. Boot and download progress ride
// the cloud's own channels (cloud:progress, cloud:prep); the render's progress comes through onProgress.
import fs from 'node:fs'
import path from 'node:path'
import { IMAGE_FAMILIES, imageGraph } from './images.js'
import { comboOptions } from './setup.js'

const slug = (s) => String(s || 'world').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '').slice(0, 40) || 'world'

// Step 1's look: a greybox previz frame (an untextured clay render with mannequin people), the same framing as
// the input. WorldMirror reads geometry, not texture, so the prompt strips everything that reconstructs as noise.
// H3 Image's prompt guide: call the reference <Picture 1>, say what stays, then describe the finished picture.
export const PREVIZ_PROMPT =
  '<Picture 1> keeps its exact camera angle, framing, composition, and the position and rough shape of every ' +
  'object. The finished picture is a clean 3D greybox previz render of <Picture 1>, like an untextured clay ' +
  'render from a 3D program: every surface rebuilt as simple smooth matte geometry — buildings, furniture and ' +
  'props as plain light-grey blocks with soft edges, people as plain grey mannequins, trees and plants as ' +
  'faceted low-poly shapes, vehicles as simple smooth forms. No textures, no photographic detail, no text or ' +
  'logos; flat light-grey materials with soft ambient occlusion and simple soft daylight.'

// The step-1 graph: MiniMax H3 Image's edit with the greybox prompt, the input picture as its one reference
// (<Picture 1>), at its 4 MP floor (it's weak below 4) and the input's own shape. The files are picked from the
// ComfyUI's lists — on the cloud those lists include every catalog model it can download (cloudprep's
// augmentInfo), so naming one the volume lacks downloads it at submit, once. The text encoder is H3 video's own
// Qwen3-VL 32B, so a cloud that renders H3 already has it.
export function previzGraph(info, { image, name, megapixels = 4 }) {
  const f = IMAGE_FAMILIES.find((x) => x.id === 'h3image')
  const unet = (comboOptions(info, 'UNETLoader', 'unet_name') || []).find((u) => f.unet.test(u))
  const clips = comboOptions(info, 'CLIPLoader', 'clip_name') || []
  const te = f.te.files.find((t) => clips.includes(t)) || clips.find((c) => /qwen3vl_32b_minimax_h3/i.test(c))
  const vae = (comboOptions(info, 'VAELoader', 'vae_name') || []).find((v) => f.vae.includes(v))
  if (!unet || !te || !vae) throw new Error('The cloud can’t paint the previz picture: MiniMax H3 Image (its model and VAE, and H3’s Qwen3-VL 32B text encoder) isn’t in its model lists. Wake the cloud GPU once from the Cloud page and try again.')
  return imageGraph({ family: 'h3image', mode: 'edit', unet, te, vae, prompt: PREVIZ_PROMPT, refs: [image], megapixels, width: 2048, height: 2048, count: 1, seed: 4210, steps: f.steps, cfg: f.cfg, prefix: `iv_world_previz_${slug(name)}` })
}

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
    out.note = 'The first world sets your cloud up (one time, about 30–60 minutes): the pod installs the HY-World 2.0 pack and downloads the WorldMirror 2.0 models (about 5 GB) into your cloud storage, then the world renders. Each world renders in two steps: its picture is repainted as a clean greybox previz, then the previz becomes the 3D world. Later worlds start in minutes.'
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

  // The previz picture a step-1 job saved (SaveImage lists it in the history): copied into the worlds folder as
  // <prefix>.png so it can be looked at, reused, and fed to step 2.
  async collectImage(promptId, prefix) {
    const studio = this.studio()
    const h = (await studio.comfy.history(promptId).catch(() => null))?.[promptId]
    const files = []
    for (const out of Object.values(h?.outputs || {})) for (const f of out.images || []) if (f.type !== 'input') files.push(f)
    const pick = files.find((f) => f.filename?.startsWith(prefix)) || files[0]
    if (!pick) throw new Error('The previz render finished but saved no picture.')
    const src = await studio.localCopy({ url: studio.comfy.viewUrl(pick) }, path.join(this.dir, '_comfy'))
    const dest = path.join(this.dir, `${prefix}.png`)
    fs.copyFileSync(src, dest)
    if (path.dirname(src) === path.join(this.dir, '_comfy')) fs.rmSync(src, { force: true })
    return dest
  }

  // A picture on this PC to a world, setup included: pod up (installing the pack when the volume's boot is
  // stale), then the two steps — the picture repainted as a greybox previz, the previz reconstructed as the
  // world — each queued, waited on and reported through onProgress. previz: false skips step 1 for a picture
  // that is already a previz/clay render. The first run's model downloads are asked about and reported by the
  // cloud's own flow (cloud:prep).
  async generate({ imagePath, name, previz = true, onProgress = () => {} }) {
    const studio = this.studio()
    if (!studio.comfy.ownCloud) throw new Error('3D worlds render on your own cloud (RunPod): set it up on the Cloud page and switch Render on to the cloud.')
    if (!imagePath || !fs.existsSync(imagePath)) throw new Error('That picture isn’t on this PC.')
    const title = String(name || '').trim() || path.basename(imagePath, path.extname(imagePath))
    const stamp = Date.now().toString(36)
    const saveName = `${slug(title)}_${stamp}`
    const world = { id: `world_${stamp}`, name: title, sourceImage: imagePath, previzImage: null, file: null, jobId: null, status: 'running', createdAt: new Date().toISOString() }
    this.record(world)
    try {
      if (this.wake) await this.wake()
      let source = imagePath
      if (previz) {
        const info = await studio.comfy.objectInfo()
        const pgraph = previzGraph(info, { image: await studio.comfy.upload(imagePath, 'iv_studio/worlds'), name: saveName })
        const pmissing = this.missingNodes(pgraph, info)
        if (pmissing.length) throw new Error(`The cloud ComfyUI is too old for the previz step (${pmissing.join(', ')} — MiniMax H3 Image needs ComfyUI 0.45 or newer). Stop the cloud GPU on the Cloud page and generate again: the pod updates ComfyUI as it boots.`)
        const pjob = await studio.submitGraph({ kind: 'world', graph: pgraph, name: `${title} (previz picture)`, plan: { world: { image: imagePath, name: title, step: 'previz' }, resolved: {} } })
        const pj = await this.wait(pjob.id, onProgress)
        world.previzImage = await this.collectImage(pj.promptId, `iv_world_previz_${slug(saveName)}`)
        source = world.previzImage
      }
      const graph = this.graph({ image: await studio.comfy.upload(source, 'iv_studio/worlds'), name: saveName })
      const missing = this.missingNodes(graph, await studio.comfy.objectInfo())
      if (missing.length) throw new Error(`The cloud ComfyUI doesn’t have the HY-World 2.0 nodes (${missing.join(', ')}). Its pod installs them at boot: stop the cloud GPU on the Cloud page and try again.`)
      const job = await studio.submitGraph({ kind: 'world', graph, name: title, plan: { world: { image: source, name: title, step: 'world' }, resolved: {} } })
      world.jobId = job.id
      this.record(world)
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
