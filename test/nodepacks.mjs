// The node pack installer (src/service/nodepacks.js) without the network: which packs a ComfyUI needs, its
// Python, the requirements it may install, copying Techlit Studio's own pack, and leaving existing folders alone.
//   node test/nodepacks.mjs
import assert from 'node:assert/strict'
import fs from 'node:fs'
import http from 'node:http'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { spawnSync } from 'node:child_process'
import JSZip from 'jszip'
import { findPython, installPacks, missingPacks, packsNeedingRuntime, packsOutdated, pcPacks, requirementsFor, runtimeReady } from '../src/service/nodepacks.js'
import { explainRenderError } from '../src/service/studio.js'

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..')
const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, 'resources', 'models.json'), 'utf8'))
const own = manifest.node_packs.find((p) => p.classes.includes('IVShotList'))
let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}

await ok('every pack has a folder name, a pinned source and the feature it is for', () => {
  assert.ok(own, 'the IV Studio pack is located by its stable IVShotList class')
  assert.ok(own.bundled, 'the IV Studio pack has a bundled source')
  assert.equal(path.basename(own.bundled), own.dir, 'the bundled source and install directory agree')
  assert.ok(fs.existsSync(path.join(ROOT, 'resources', own.bundled, '__init__.py')), own.bundled)
  for (const p of manifest.node_packs) {
    assert.ok(p.dir && p.for && p.classes.length, p.label)
    assert.ok(p.bundled || p.registry || (p.git && /^[0-9a-f]{40}$/.test(p.commit)), `${p.label}: needs a registry release, a full commit or bundled`)
    if (p.registry) assert.match(p.registry, /^https:\/\/cdn\.comfy\.org\/[^/]+\/[^/]+\/\d+\.\d+\.\d+\/node\.(zip|tar\.gz)$/)
    if (p.bundled) assert.ok(fs.existsSync(path.join(ROOT, 'resources', p.bundled, '__init__.py')), p.bundled)
  }
  assert.equal(new Set(manifest.node_packs.map((p) => p.dir)).size, manifest.node_packs.length, 'folder names are unique')
})

await ok('pcPacks keeps PC-only (cloud: false) packs for a local GPU ComfyUI, unlike the RunPod editor list', async () => {
  const { designPacks } = await import('../src/service/designcomfy.js')
  const pc = pcPacks(manifest, { linux: true }).map((p) => p.dir)
  const editor = designPacks(manifest, { linux: true }).map((p) => p.dir)
  for (const p of manifest.node_packs.filter((x) => x.cloud === false && !x.windowsOnly)) {
    assert.ok(pc.includes(p.dir), `${p.dir} belongs on a local GPU ComfyUI`)
    assert.ok(!editor.includes(p.dir), `${p.dir} is not on RunPod, so not in the RunPod clone`)
  }
})

await ok('cloud-only packs never install on a PC', () => {
  const none = missingPacks(manifest, {}).map((p) => p.dir)
  const linux = missingPacks(manifest, {}, { linux: true }).map((p) => p.dir)
  for (const p of manifest.node_packs.filter((p) => p.cloudOnly)) assert.ok(!none.includes(p.dir) && !linux.includes(p.dir), `${p.label}: the pod installs it at boot`)
})

await ok('missing packs: any absent node, and never the other OS’s pack', () => {
  const all = Object.fromEntries(manifest.node_packs.flatMap((p) => p.classes).map((c) => [c, {}]))
  assert.deepEqual(missingPacks(manifest, all), [])
  const noIv = { ...all }
  delete noIv.IVShotList
  assert.deepEqual(missingPacks(manifest, noIv).map((p) => p.dir), [own.dir])
  const none = missingPacks(manifest, {}).map((p) => p.dir)
  assert.ok(none.includes('comfyui-dlss5-enhancer-v15') && !none.includes('comfyui-frame-interpolation'))
  const linux = missingPacks(manifest, {}, { linux: true }).map((p) => p.dir)
  assert.ok(!linux.includes('comfyui-dlss5-enhancer-v15') && linux.includes('comfyui-frame-interpolation'))
})

await ok('every node type the Director template uses is core or claimed by a pack', () => {
  // the check that would have caught LayerStyle/iTools/SolAttn missing: a shipped workflow whose nodes no
  // pack owns opens with "missing custom nodes" on the pod and the design canvas alike.
  const CORE = new Set([
    'SetNode', 'GetNode', 'PrimitiveNode', 'PrimitiveBoolean', 'PrimitiveStringMultiline', 'PrimitiveInteger',
    'PrimitiveFloat', 'MarkdownNote', 'PreviewImage', 'PreviewAudio', 'LoadImage', 'LoadImageMask',
    'UNETLoader', 'UnetLoaderGGUF', 'VAELoader', 'CLIPLoader', 'DualCLIPLoader', 'TripleCLIPLoader',
    'CheckpointLoaderSimple', 'LoraLoader', 'LoraLoaderModelOnly', 'ControlNetLoader',
    'ImageFromBatch', 'ImageBatchToImageList', 'RepeatImageBatch', 'ImageScale'
  ])
  const claimed = new Set(manifest.node_packs.flatMap((p) => p.classes))
  const graph = JSON.parse(fs.readFileSync(path.join(ROOT, 'resources', 'workflows', 'muse_minimax_h3_director_V1.2.json'), 'utf8'))
  const types = [...new Set(graph.nodes.map((node) => node.type))].filter((type) => !CORE.has(type))
  const uncovered = types.filter((type) => !claimed.has(type))
  assert.deepEqual(uncovered, [], `no pack claims: ${uncovered.join(', ')}`)
})

await ok('requirements keep ComfyUI’s torch and skip git+ lines without git', () => {  const text = '# comment\ntorch\ntorchvision>=0.20\nnumpy\n\nxformers\nopencv-python\ngit+https://github.com/facebookresearch/sam2\n'
  assert.deepEqual(requirementsFor(text), { kept: ['numpy', 'opencv-python', 'git+https://github.com/facebookresearch/sam2'], skipped: ['torch', 'torchvision>=0.20', 'xformers'] })
  assert.deepEqual(requirementsFor(text, { git: false }).kept, ['numpy', 'opencv-python'])
})

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'iv-nodes-test-'))
try {
  await ok('ComfyUI’s Python: the portable build, a venv in ComfyUI or beside it', () => {
    const portable = path.join(tmp, 'portable')
    fs.mkdirSync(path.join(portable, 'ComfyUI'), { recursive: true })
    fs.mkdirSync(path.join(portable, 'python_embeded'))
    fs.writeFileSync(path.join(portable, 'python_embeded', 'python.exe'), '')
    assert.equal(findPython(path.join(portable, 'ComfyUI'), 'win32'), path.join(portable, 'python_embeded', 'python.exe'))
    const venv = path.join(tmp, 'venv', 'ComfyUI')
    fs.mkdirSync(path.join(venv, '.venv', 'bin'), { recursive: true })
    fs.writeFileSync(path.join(venv, '.venv', 'bin', 'python'), '')
    assert.equal(findPython(venv, 'linux'), path.join(venv, '.venv', 'bin', 'python'))
    assert.equal(findPython(path.join(tmp, 'nothing'), 'win32'), null)
  })

  await ok('Techlit Studio’s own pack is copied in; a folder already there is left alone', async () => {
    const customNodes = path.join(tmp, 'custom_nodes')
    fs.mkdirSync(path.join(customNodes, 'rgthree-comfy'), { recursive: true })
    fs.writeFileSync(path.join(customNodes, 'rgthree-comfy', 'mine.txt'), 'keep me')
    const packs = manifest.node_packs.filter((p) => p === own || p.dir === 'rgthree-comfy')
    const steps = []
    const results = await installPacks(packs, { customNodes, python: null, resourcesDir: path.join(ROOT, 'resources'), onProgress: (u) => steps.push(`${u.dir}:${u.step}`) })
    assert.deepEqual(results.map((r) => [r.dir, r.status]), [['rgthree-comfy', 'skipped'], [own.dir, 'installed']].sort((a, b) => packs.findIndex((p) => p.dir === a[0]) - packs.findIndex((p) => p.dir === b[0])))
    assert.ok(fs.existsSync(path.join(customNodes, own.dir, '__init__.py')))
    assert.equal(fs.readFileSync(path.join(customNodes, 'rgthree-comfy', 'mine.txt'), 'utf8'), 'keep me')
    assert.ok(steps.includes(`${own.dir}:done`) && steps.includes('rgthree-comfy:skipped'))
  })

  // GitHub #36: the DLSS pack's nodes load without its runtime, and every DLSS finish then fails
  const dlss = manifest.node_packs.find((p) => p.dir === 'comfyui-dlss5-enhancer-v15')
  await ok('the DLSS runtime counts in its folder or where config.json points, and a pack without it is found', () => {
    assert.equal(dlss.runtime.exe, 'VE_CLI.exe')
    const customNodes = path.join(tmp, 'rt', 'custom_nodes')
    const dir = path.join(customNodes, dlss.dir)
    fs.mkdirSync(path.join(dir, 'runtime'), { recursive: true })
    assert.equal(runtimeReady(dir, dlss.runtime), false)
    assert.deepEqual(packsNeedingRuntime(manifest, customNodes).map((p) => p.dir), [dlss.dir])
    assert.deepEqual(packsNeedingRuntime(manifest, customNodes, { linux: true }), [], 'DLSS is Windows only')
    const elsewhere = path.join(tmp, 'rt', 'Visual Enhancer')
    fs.mkdirSync(elsewhere, { recursive: true })
    fs.writeFileSync(path.join(elsewhere, 'VE_CLI.exe'), '')
    fs.writeFileSync(path.join(dir, 'config.json'), JSON.stringify({ runtime_dir: elsewhere }))
    assert.equal(runtimeReady(dir, dlss.runtime), true)
    fs.rmSync(path.join(dir, 'config.json'))
    fs.writeFileSync(path.join(dir, 'runtime', 'VE_CLI.exe'), '')
    assert.equal(runtimeReady(dir, dlss.runtime), true)
    assert.deepEqual(packsNeedingRuntime(manifest, customNodes), [])
  })

  const py = ['python3', 'python'].find((c) => spawnSync(c, ['-c', 'print(1)'], { encoding: 'utf8' }).stdout?.trim() === '1')
  await ok(`a downloaded pack installs when custom_nodes doesn't exist yet${py ? '' : ' (skipped: no Python here)'}`, async () => {
    if (!py) return
    const zip = new JSZip()
    zip.file('example-pack-0123456789abcdef/__init__.py', '# example pack\n')
    const archive = await zip.generateAsync({ type: 'nodebuffer' })
    const srv = http.createServer((req, res) => {
      res.setHeader('content-type', 'application/zip')
      res.end(archive)
    })
    await new Promise((r) => srv.listen(0, '127.0.0.1', r))
    const customNodes = path.join(tmp, 'fresh', 'custom_nodes')
    try {
      const pack = { dir: 'example-pack', label: 'Example pack', registry: `http://127.0.0.1:${srv.address().port}/example/example-pack/1.0.0/node.zip`, classes: ['ExampleNode'] }
      const [r] = await installPacks([pack], { customNodes, python: py, resourcesDir: path.join(ROOT, 'resources') })
      assert.equal(r.status, 'installed', r.detail)
      assert.equal(fs.readFileSync(path.join(customNodes, 'example-pack', '__init__.py'), 'utf8'), '# example pack\n')
    } finally {
      srv.close()
    }
  })

  await ok(`a pack already there still gets its runtime script run${py ? '' : ' (skipped: no Python here)'}`, async () => {
    if (!py) return
    const customNodes = path.join(tmp, 'rt2', 'custom_nodes')
    const dir = path.join(customNodes, dlss.dir)
    fs.mkdirSync(dir, { recursive: true })
    // a stand-in for the pack's install.py: makes runtime/VE_CLI.exe the way the real one does after its download
    fs.writeFileSync(path.join(dir, 'install.py'), "import os\nos.makedirs('runtime', exist_ok=True)\nopen(os.path.join('runtime','VE_CLI.exe'),'w').close()\n")
    const steps = []
    const [r] = await installPacks([dlss], { customNodes, python: py, resourcesDir: path.join(ROOT, 'resources'), onProgress: (u) => steps.push(u.step) })
    assert.equal(r.status, 'skipped')
    assert.equal(r.runtime, 'installed')
    assert.ok(steps.includes('runtime'))
    assert.ok(fs.existsSync(path.join(dir, 'runtime', 'VE_CLI.exe')))
    // without ComfyUI's Python it says how to do it by hand
    fs.rmSync(path.join(dir, 'runtime'), { recursive: true })
    const [r2] = await installPacks([dlss], { customNodes, python: null, resourcesDir: path.join(ROOT, 'resources') })
    assert.equal(r2.runtime, 'failed')
    assert.match(r2.runtimeDetail, /install\.py/)
  })

  await ok("an older copy of Techlit Studio's own pack is updated even when every node loads", async () => {
    const customNodes = path.join(tmp, 'outdated')
    const dir = path.join(customNodes, own.dir)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'VERSION'), String(own.version - 1))
    fs.writeFileSync(path.join(dir, '__init__.py'), '# old')
    assert.deepEqual(packsOutdated(manifest, customNodes).map((p) => p.dir), [own.dir])
    const [r] = await installPacks([own], { customNodes, python: null, resourcesDir: path.join(ROOT, 'resources') })
    assert.equal(r.status, 'installed')
    assert.equal(fs.readFileSync(path.join(dir, 'VERSION'), 'utf8').trim(), String(own.version))
    assert.match(fs.readFileSync(path.join(dir, '__init__.py'), 'utf8'), /SEE_THROUGH/)
    assert.deepEqual(packsOutdated(manifest, customNodes), [])
  })

  await ok('the VE_CLI.exe render error says what to press', () => {
    const raw = "DLSS5_Enhance_Video: Could not find VE_CLI.exe. Searched: [WindowsPath('D:/x/runtime')]. Run install_runtime.py or set DLSS5_V15_RUNTIME_DIR."
    assert.match(explainRenderError(raw), /Install missing node packs/)
    assert.ok(explainRenderError(raw).includes(raw))
    assert.equal(explainRenderError('KSampler: out of memory'), 'KSampler: out of memory')
  })
} finally {
  fs.rmSync(tmp, { recursive: true, force: true })
}

console.log(`\n${n} checks passed`)
