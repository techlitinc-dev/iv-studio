// 3D worlds' two-step generate (src/service/worlds.js): step 1 repaints the location's picture as a greybox
// previz (MiniMax H3 Image's edit, previzGraph), step 2 reconstructs the previz — never the raw picture — into
// the world with the template. Checked with a stand-in Studio: the two jobs in order, the previz picture fed
// to the world graph, the record keeping both files, and previz: false skipping step 1.
//   node test/worlds.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { PREVIZ_PROMPT, Worlds, previzGraph } from '../src/service/worlds.js'

let n = 0
const ok = (cond, name) => (assert.ok(cond, name), n++, console.log('ok', name))
const here = path.dirname(fileURLToPath(import.meta.url))
const resourcesDir = path.join(here, '..', 'resources')

// an objectInfo with MiniMax H3 Image (its node and files, and H3 video's text encoder), the previz graph's
// stock nodes, and every class the world template names
const H3I = { unet: 'MiniMax H3/minimax_h3_image_pruned_int8_convrot.safetensors', te: 'qwen3vl_32b_minimax_h3_int4_convrot.safetensors', vae: 'minimax_h3_image_vae_fp16.safetensors' }
const STOCK = ['UNETLoader', 'CLIPLoader', 'VAELoader', 'LoadImage', 'ImageScaleToTotalPixels', 'GetImageSize', 'MiniMaxH3ImageConditioning', 'ConditioningZeroOut', 'KSampler', 'VAEDecode', 'SaveImage']
const template = JSON.parse(fs.readFileSync(path.join(resourcesDir, 'cloud', 'worlds', 'world_from_image.json'), 'utf8'))
const info = (withH3Image = true, { withNode = true } = {}) => ({
  ...Object.fromEntries(Object.values(template).map((t) => [t.class_type, { input: { required: {} } }])),
  ...Object.fromEntries(STOCK.filter((c) => withNode || c !== 'MiniMaxH3ImageConditioning').map((c) => [c, { input: { required: {} } }])),
  ...(withH3Image
    ? {
        UNETLoader: { input: { required: { unet_name: [[H3I.unet, 'minimax_h3_fl2va_pruned_int8_convrot.safetensors']] } } },
        CLIPLoader: { input: { required: { clip_name: [[H3I.te]] } } },
        VAELoader: { input: { required: { vae_name: [[H3I.vae, 'minimax_h3_video_vae_int8_convrot.safetensors']] } } }
      }
    : {})
})

// previzGraph: the H3 Image edit with the greybox prompt
{
  const g = previzGraph(info(), { image: 'up_kitchen.png', name: 'Kitchen Night_x1' })
  const nodes = Object.values(g)
  const cond = nodes.find((x) => x.class_type === 'MiniMaxH3ImageConditioning')
  ok(cond && cond.inputs.prompt === PREVIZ_PROMPT && /<Picture 1>/.test(PREVIZ_PROMPT), 'the previz graph paints with the greybox prompt, the reference named <Picture 1>')
  ok(nodes.find((x) => x.class_type === 'UNETLoader').inputs.unet_name === H3I.unet && nodes.find((x) => x.class_type === 'CLIPLoader').inputs.clip_name === H3I.te && nodes.find((x) => x.class_type === 'VAELoader').inputs.vae_name === H3I.vae, 'it picks H3 Image’s checkpoint and VAE and H3 video’s own text encoder (subfolder paths included)')
  const load = nodes.find((x) => x.class_type === 'LoadImage')
  const scale = nodes.find((x) => x.class_type === 'ImageScaleToTotalPixels')
  ok(load.inputs.image === 'up_kitchen.png' && scale.inputs.megapixels === 4 && JSON.stringify(cond.inputs['images.image_1']) === JSON.stringify([Object.keys(g).find((k) => g[k] === scale), 0]), 'the uploaded picture is the edit’s one reference, at H3 Image’s 4 MP floor')
  ok(cond.inputs.width[0] !== undefined && Array.isArray(cond.inputs.width), 'the result takes the input picture’s own shape')
  const sampler = nodes.find((x) => x.class_type === 'KSampler')
  ok(sampler.inputs.steps === 6 && sampler.inputs.cfg === 1 && sampler.inputs.sampler_name === 'euler', 'H3 Image’s own sampling: 6 steps, no CFG, euler')
  ok(nodes.find((x) => x.class_type === 'SaveImage').inputs.filename_prefix === 'iv_world_previz_kitchen_night_x1', 'the previz save name carries the world’s name')
  assert.throws(() => previzGraph(info(false), { image: 'x.png', name: 'x' }), /H3 Image/)
  n++
  console.log('ok without H3 Image in the lists it says what’s missing')
}

// generate(): two jobs in order, the previz fed to the world, the record keeping both files
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-worlds-test-'))
const picture = path.join(tmp, 'kitchen.png')
fs.writeFileSync(picture, 'png')
const stubStudio = () => {
  const s = { jobs: [], uploads: [] }
  s.comfy = {
    ownCloud: true,
    url: 'http://pod',
    headers: () => ({}),
    objectInfo: async () => info(),
    upload: async (p) => (s.uploads.push(p), `up_${path.basename(p)}`),
    // what the pod would answer: the previz job's saved picture, the world job's saved GLB
    history: async (pid) => {
      const job = s.jobs.find((j) => `p_${j.id}` === pid)
      if (!job) return {}
      const out = Object.values(job.graph).some((x) => x.class_type === 'MiniMaxH3ImageConditioning')
        ? { images: [{ filename: `${Object.values(job.graph).find((x) => x.class_type === 'SaveImage').inputs.filename_prefix}_00001_.png`, subfolder: '', type: 'output' }] }
        : { '3d': [{ filename: `${Object.values(job.graph).find((x) => x.class_type === 'SaveGLB').inputs.filename_prefix}_00001_.glb`, subfolder: '', type: 'output' }] }
      return { [pid]: { outputs: { 1: out } } }
    },
    viewUrl: (f) => `http://pod/view?filename=${f.filename}`
  }
  s.submitGraph = async ({ graph, name }) => {
    const id = `job${s.jobs.length + 1}`
    s.jobs.push({ id, graph, name })
    return { id }
  }
  s.refreshJob = async (id) => ({ id, status: 'success', promptId: `p_${id}` })
  s.localCopy = async ({ url }) => {
    // what the pod would send back: a real file named after the url's filename
    const f = path.join(tmp, 'pod', new URL(url).searchParams.get('filename'))
    fs.mkdirSync(path.dirname(f), { recursive: true })
    if (!fs.existsSync(f)) fs.writeFileSync(f, 'bytes')
    return f
  }
  return s
}

{
  const studio = stubStudio()
  const w = new Worlds({ dataDir: tmp, resourcesDir, studio: () => studio, wake: async () => {} })
  const done = await w.generate({ imagePath: picture, name: 'Kitchen' })
  ok(studio.jobs.length === 2, 'generate runs two jobs: the previz picture, then the world')
  const [p, worldJob] = studio.jobs
  ok(p.name === 'Kitchen (previz picture)' && Object.values(p.graph).some((x) => x.class_type === 'MiniMaxH3ImageConditioning'), 'job 1 is the H3 Image greybox repaint')
  ok(Object.values(worldJob.graph).some((x) => x.class_type === 'VNCCS_WorldMirrorV2_3D'), 'job 2 is the WorldMirror template')
  const worldLoad = Object.values(worldJob.graph).find((x) => x.class_type === 'LoadImage')
  ok(/^up_iv_world_previz_kitchen_/.test(worldLoad.inputs.image), 'the world reconstructs the previz picture, not the raw one')
  ok(done.status === 'success' && fs.existsSync(done.file) && /\.glb$/.test(done.file), 'the world’s GLB lands in the worlds folder')
  ok(done.previzImage && fs.existsSync(done.previzImage) && /iv_world_previz_kitchen_/.test(done.previzImage), 'the previz picture is kept beside it')
  const rec = w.list().find((x) => x.id === done.id)
  ok(rec.status === 'success' && rec.previzImage === done.previzImage, 'the record keeps the previz picture and the outcome')

  // a failed step 1 records the error and never queues the world
  const broken = stubStudio()
  broken.refreshJob = async (id) => ({ id, status: 'error', error: 'oom' })
  const w2 = new Worlds({ dataDir: tmp, resourcesDir, studio: () => broken, wake: async () => {} })
  await assert.rejects(() => w2.generate({ imagePath: picture, name: 'Street' }), /oom/)
  ok(broken.jobs.length === 1 && w2.list().find((x) => x.name === 'Street').status === 'error', 'a failed previz step records the error and skips the world')

  // previz: false: a picture that is already a clay render goes straight to the world
  const direct = stubStudio()
  const w3 = new Worlds({ dataDir: tmp, resourcesDir, studio: () => direct, wake: async () => {} })
  const d3 = await w3.generate({ imagePath: picture, name: 'Office', previz: false })
  ok(direct.jobs.length === 1 && d3.previzImage === null && Object.values(direct.jobs[0].graph).find((x) => x.class_type === 'LoadImage').inputs.image === 'up_kitchen.png', 'previz: false reconstructs the picture as given, in one job')

  // a ComfyUI older than MiniMax H3 Image (no MiniMaxH3ImageConditioning, as on the v0.44 pods) is refused
  // with what to do, before any job is queued — not ComfyUI's raw /prompt 400
  const old = stubStudio()
  old.comfy.objectInfo = async () => info(true, { withNode: false })
  const w4 = new Worlds({ dataDir: tmp, resourcesDir, studio: () => old, wake: async () => {} })
  await assert.rejects(() => w4.generate({ imagePath: picture, name: 'Garden' }), /ComfyUI 0\.45 or newer/)
  ok(old.jobs.length === 0 && w4.list().find((x) => x.name === 'Garden').status === 'error', 'an old ComfyUI stops the previz step before it queues, saying to restart the pod')
}

fs.rmSync(tmp, { recursive: true, force: true })
console.log(`worlds: ${n} checks passed`)
