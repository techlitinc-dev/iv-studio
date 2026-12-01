// The Blender round trip (src/service/blender.js): finding Blender, the export bundle's film.json,
// the IVS progress lines, and the service itself (export -> a fake Blender "renders" -> import back),
// all without Blender or a GPU.
//   node test/blender.mjs
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { Blender, bundleFilm, candidates, parseProgress, versionOf } from '../src/service/blender.js'

let n = 0
const ok = async (name, fn) => {
  await fn()
  n++
  console.log(`ok  ${name}`)
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'iv-blender-test-'))

const film = {
  id: 'film1',
  name: 'Bus Stop',
  aspect: '16:9',
  cast: [{ characterId: 'tess', as: 'Tess', face: '/faces/tess.png', outfit: 'red coat' }],
  locations: [{ id: 'l1', name: 'Bus stop', description: 'rain', pictures: ['/places/stop.png'] }],
  props: [],
  scenes: [
    {
      id: 'sc1',
      heading: 'INT. BUS STOP - DAY',
      shots: [
        {
          id: 'sh1',
          action: 'Tess waits.',
          camera: '35mm, static',
          seconds: 5,
          characters: ['Tess'],
          sketch: '/sketches/1_1.png',
          stage: { people: [{ name: 'Tess', x: 0, y: 0, facing: 0, to: null }], camera: { x: 0, y: -3, facing: 0, lens: 'normal', move: 'push', height: 'eye' } },
          voiceLine: { file: '/voices/line1.wav' },
          state: { status: 'finished', final: { path: '/takes/final1.mp4' }, candidates: [{ n: 1, path: '/takes/p1.mp4' }] }
        },
        { id: 'sh2', action: 'A bus passes.', camera: '24mm, arc', seconds: 4, characters: [], state: { status: 'draft', candidates: [] } }
      ]
    }
  ]
}
const characters = [{ id: 'tess', name: 'Tess', trigger: 'tess', pictures: ['/faces/tess.png'] }]

await ok('candidates finds Blender per platform, newest folder first, plus PATH', () => {
  const win = candidates({ platform: 'win32', env: { ProgramFiles: 'C:\\PF', PATH: 'C:\\Tools' }, readdir: () => ['Blender 4.1', 'Blender 4.3', 'NotBlender'], exists: (p) => p.endsWith('blender.exe') })
  assert.ok(win[0].includes('Blender 4.3'), 'the newest install leads')
  assert.ok(win.some((p) => p.includes('Tools') && p.endsWith('blender.exe')), 'PATH is scanned')
  const mac = candidates({ platform: 'darwin', env: { PATH: '', HOME: '/Users/x' }, exists: (p) => p === '/Applications/Blender.app/Contents/MacOS/Blender' })
  assert.deepEqual(mac, ['/Applications/Blender.app/Contents/MacOS/Blender'])
  const linux = candidates({ platform: 'linux', env: { PATH: '/usr/bin', HOME: '/home/x' }, exists: (p) => p === '/usr/bin/blender' })
  assert.deepEqual(linux, ['/usr/bin/blender'], 'missing files drop out, PATH deduped')
  const download = candidates({ platform: 'linux', env: { PATH: '', HOME: '/home/x' }, readdir: (d) => (d === '/home/x/Downloads' ? ['blender-5.3.0-linux-x64'] : []), exists: (p) => p === '/home/x/Downloads/blender-5.3.0-linux-x64/blender' })
  assert.deepEqual(download, ['/home/x/Downloads/blender-5.3.0-linux-x64/blender'], 'a Blender tarball extracted into Downloads is found')
})

await ok('versionOf reads the version line and forgives a failure', async () => {
  assert.equal(await versionOf('x', async () => ({ stdout: 'Blender 4.2.3\n\tbuild date...' })), '4.2.3')
  assert.equal(
    await versionOf('x', async () => {
      throw new Error('no')
    }),
    null
  )
})

await ok('the bundle film carries everything, media paths moved into media/', () => {
  const { film: json, files } = bundleFilm(film, characters, { takes: false })
  const sh = json.scenes[0].shots[0]
  assert.equal(sh.sketch, 'media/1_1.png')
  assert.equal(sh.voiceLine.file, 'media/line1.wav')
  assert.equal(sh.state.final.path, null, 'takes stay home unless asked for')
  assert.equal(sh.state.candidates[0].path, null)
  assert.equal(json.cast[0].face, 'media/tess.png')
  assert.equal(json.locations[0].pictures[0], 'media/stop.png')
  assert.deepEqual(json.characters, [{ id: 'tess', name: 'Tess', trigger: 'tess', pictures: ['media/tess.png'] }], 'the preset’s picture is the face already copied')
  assert.deepEqual(files.map((f) => f.rel).sort(), ['media/1_1.png', 'media/line1.wav', 'media/stop.png', 'media/tess.png'])
  const withTakes = bundleFilm(film, characters, { takes: true })
  assert.equal(withTakes.film.scenes[0].shots[0].state.final.path, 'media/final1.mp4')
  assert.equal(withTakes.film.scenes[0].shots[0].state.candidates[0].path, 'media/p1.mp4')
})

await ok('same-named media from different folders never overwrite each other', () => {
  const f = JSON.parse(JSON.stringify(film))
  f.scenes[0].shots[1].sketch = '/other/1_1.png'
  const { files } = bundleFilm(f, characters, {})
  const rels = files.map((x) => x.rel)
  assert.equal(new Set(rels).size, rels.length, 'every rel is unique')
  assert.ok(rels.includes('media/2_1_1.png'))
})

await ok('the IVS progress lines parse; anything else is ignored', () => {
  assert.deepEqual(parseProgress('IVS BUILD scene 2/3 Kitchen'), { kind: 'build', i: 2, total: 3, label: 'Kitchen' })
  assert.deepEqual(parseProgress('IVS SHOT 2/8 1.2 (48 frames)'), { kind: 'shot', i: 2, total: 8, label: '1.2 (48 frames)' })
  assert.equal(parseProgress('IVS DONE 8 shots -> /out').kind, 'done')
  assert.equal(parseProgress('IVS WARN Workbench render failed').kind, 'warn')
  assert.equal(parseProgress('Blender 4.2.3'), null)
  assert.equal(parseProgress(''), null)
})

// a fake Blender: writes the mp4s and the manifest previz_build.py would, printing the same IVS lines
function fakeBlender() {
  const spawnImpl = (exe, args) => {
    const child = new EventEmitter()
    child.stdout = new EventEmitter()
    child.stderr = new EventEmitter()
    const bundle = args[args.indexOf('--') + 1]
    setImmediate(() => {
      const outDir = path.join(bundle, 'out')
      fs.mkdirSync(outDir, { recursive: true })
      child.stdout.emit('data', 'IVS BUILD scene 1/1 INT. BUS STOP - DAY\n')
      child.stdout.emit('data', 'IVS SHOT 1/2 1.1 (120 frames)\n')
      fs.writeFileSync(path.join(outDir, 'shot_1_1.mp4'), 'one')
      child.stdout.emit('data', 'IVS SHOT 2/2 1.2 (96 frames)\n')
      fs.writeFileSync(path.join(outDir, 'shot_1_2.mp4'), 'two')
      fs.writeFileSync(
        path.join(outDir, 'previz.json'),
        JSON.stringify({
          app: 'iv-studio',
          film: { id: 'film1', name: 'Bus Stop' },
          fps: 24,
          shots: [
            { scene: 'INT. BUS STOP - DAY', label: '1.1', file: 'shot_1_1.mp4', seconds: 5, frames: 120, camera: { lens: 'normal', move: 'push', height: 'eye' }, people: ['Tess'], action: 'Tess waits.', prompt: 'Tess at the stop.' },
            { scene: 'INT. BUS STOP - DAY', label: '1.2', file: 'shot_1_2.mp4', seconds: 4, frames: 96, camera: { lens: 'wide', move: 'arc-left', height: 'eye' }, people: [], action: 'A bus passes.', prompt: '' }
          ]
        })
      )
      child.stdout.emit('data', 'IVS DONE 2 shots -> out\n')
      child.emit('close', 0)
    })
    return child
  }
  return spawnImpl
}

await ok('export -> build (fake Blender) -> the clips and their camera data are runs', async () => {
  const dataDir = tmp()
  const resDir = tmp()
  fs.mkdirSync(path.join(resDir, 'blender'), { recursive: true })
  fs.writeFileSync(path.join(resDir, 'blender', 'previz_build.py'), '# script')
  const mediaDir = tmp()
  for (const f of ['1_1.png', 'line1.wav', 'tess.png', 'stop.png']) fs.writeFileSync(path.join(mediaDir, f), f)
  const localFilm = JSON.parse(JSON.stringify(film))
  const sh = localFilm.scenes[0].shots[0]
  sh.sketch = path.join(mediaDir, '1_1.png')
  sh.voiceLine.file = path.join(mediaDir, 'line1.wav')
  localFilm.cast[0].face = path.join(mediaDir, 'tess.png')
  localFilm.locations[0].pictures[0] = path.join(mediaDir, 'stop.png')
  const films = { view: async () => localFilm, shotList: () => '# Bus Stop\n| SH001 | Tess waits. |' }
  const exe = path.join(mediaDir, 'blender')
  fs.writeFileSync(exe, 'exe')
  const b = new Blender({
    dataDir,
    resourcesDir: resDir,
    films: () => films,
    characters: () => [{ id: 'tess', name: 'Tess', pictures: [path.join(mediaDir, 'tess.png')] }],
    getExe: () => exe,
    saveExe: () => {},
    version: '1.1.25',
    exec: async () => ({ stdout: 'Blender 4.3.0\n' }),
    spawnImpl: fakeBlender()
  })

  const status = await b.status()
  assert.equal(status.version, '4.3.0')
  assert.equal(status.script, true)

  const exp = await b.exportFilm('film1')
  assert.equal(exp.scenes, 1)
  assert.equal(exp.shots, 2)
  assert.equal(exp.media, 4)
  const bundled = JSON.parse(fs.readFileSync(path.join(exp.dir, 'film.json'), 'utf8'))
  assert.equal(bundled.scenes[0].shots[0].sketch, 'media/1_1.png')
  assert.ok(fs.existsSync(path.join(exp.dir, 'previz_build.py')), 'the script travels with the bundle')
  assert.ok(fs.existsSync(path.join(exp.dir, 'storyboard.json')), 'the versioned storyboard manifest travels with the bundle')
  assert.ok(fs.existsSync(path.join(exp.dir, 'shotlist.md')))
  assert.ok(fs.existsSync(path.join(exp.dir, 'media', 'tess.png')))
  assert.equal(b.exports().length, 1)

  const progress = []
  const r = await b.build(exp.dir, { onProgress: (p) => progress.push(p) })
  assert.equal(r.rendered, 2)
  assert.deepEqual(progress.filter((p) => p.kind === 'shot').map((p) => p.i), [1, 2])
  const runs = b.runs()
  assert.equal(runs.length, 2)
  const first = runs.find((x) => x.label === '1.1')
  assert.equal(first.title, 'Bus Stop 1.1')
  assert.deepEqual(first.camera, { lens: 'normal', move: 'push', height: 'eye' })
  assert.deepEqual(first.people, ['Tess'])
  assert.equal(first.missing, false)
  assert.equal(b.sync().length, 0, 'a second check adds nothing')

  const imp = b.importFile(path.join(exp.dir, 'out', 'shot_1_1.mp4'), 'A hand render')
  assert.equal(b.runs().length, 3)
  assert.ok(fs.existsSync(imp.file), 'an import is copied into our folder')
  b.deleteRun(imp.id)
  assert.equal(b.runs().length, 2)
  assert.ok(fs.existsSync(path.join(exp.dir, 'out', 'shot_1_1.mp4')), 'the bundle’s own clip stayed')
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('direct .blend export saves scene files without rendering or an add-on', async () => {
  const dataDir = tmp()
  const resDir = tmp()
  fs.mkdirSync(path.join(resDir, 'blender'), { recursive: true })
  fs.writeFileSync(path.join(resDir, 'blender', 'previz_build.py'), '# script')
  const exe = path.join(resDir, 'blender-exe')
  fs.writeFileSync(exe, 'exe')
  const films = { view: async () => film, shotList: () => '' }
  let spawnArgs = null
  const b = new Blender({
    dataDir,
    resourcesDir: resDir,
    films: () => films,
    characters: () => [],
    getExe: () => exe,
    spawnImpl: (e, args) => {
      spawnArgs = args
      const c = new EventEmitter()
      c.stdout = new EventEmitter()
      c.stderr = new EventEmitter()
      setImmediate(() => {
        const bundle = args[args.indexOf('--') + 1]
        const scenes = path.join(bundle, 'scenes')
        fs.mkdirSync(scenes, { recursive: true })
        fs.writeFileSync(path.join(scenes, 'Scene_01_INT_BUS_STOP_DAY.blend'), 'blend')
        c.emit('close', 0)
      })
      return c
    }
  })
  const exp = await b.exportBlend('film1')
  assert.equal(exp.split, true)
  assert.equal(exp.blends.length, 1)
  assert.ok(exp.blends[0].endsWith('.blend'))
  assert.ok(spawnArgs.includes('--split') && spawnArgs.includes('--gui'), 'Blender saves without rendering or opening a GUI')
  assert.ok(spawnArgs.includes('-b'))
  assert.equal(b.exports()[0].sceneFiles, 1)
  assert.equal(b.exports()[0].blendFiles[0], exp.blends[0])
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('direct .blend export explains that Blender is required before writing a bundle', async () => {
  const dataDir = tmp()
  const resDir = tmp()
  fs.mkdirSync(path.join(resDir, 'blender'), { recursive: true })
  fs.writeFileSync(path.join(resDir, 'blender', 'previz_build.py'), '# script')
  const b = new Blender({ dataDir, resourcesDir: resDir, films: () => ({ view: async () => film }), getExe: () => null, candidatesFn: () => [] })
  await assert.rejects(() => b.exportBlend('film1'), /Blender is required to write \.blend files/)
  assert.deepEqual(b.exports(), [])
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('a missing scene file fails with Blender’s actual error, not a generic success', async () => {
  const dataDir = tmp()
  const resDir = tmp()
  fs.mkdirSync(path.join(resDir, 'blender'), { recursive: true })
  fs.writeFileSync(path.join(resDir, 'blender', 'previz_build.py'), '# script')
  const exe = path.join(resDir, 'blender-exe')
  fs.writeFileSync(exe, 'exe')
  const b = new Blender({
    dataDir,
    resourcesDir: resDir,
    films: () => ({ view: async () => film, shotList: () => '' }),
    characters: () => [],
    getExe: () => exe,
    spawnImpl: () => {
      const c = new EventEmitter()
      c.stdout = new EventEmitter()
      c.stderr = new EventEmitter()
      setImmediate(() => {
        c.stdout.emit('data', 'IVS ERROR scene file 1 could not be written: movie packing failed\n')
        c.stderr.emit('data', 'RuntimeError: movie packing failed')
        c.emit('close', 0)
      })
      return c
    }
  })
  await assert.rejects(() => b.exportBlend('film1', { takes: true }), (err) => /0 of 1 scene files/.test(err.message) && /movie packing failed/.test(err.message))
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('a build with no Blender found says so', async () => {
  const b = new Blender({ dataDir: tmp(), resourcesDir: tmp(), films: () => ({}), getExe: () => null, candidatesFn: () => [], spawnImpl: () => { throw new Error('never') } })
  await assert.rejects(() => b.build('/anywhere'), /Blender isn’t on this PC/)
})

await ok('a scene selection keeps the film’s numbering; split asks Blender for per-scene files', async () => {
  const dataDir = tmp()
  const resDir = tmp()
  fs.mkdirSync(path.join(resDir, 'blender'), { recursive: true })
  fs.writeFileSync(path.join(resDir, 'blender', 'previz_build.py'), '# script')
  const twoScenes = {
    id: 'f2',
    name: 'Two Scenes',
    aspect: '16:9',
    cast: [],
    locations: [],
    props: [],
    scenes: [
      { id: 's1', heading: 'INT. A - DAY', shots: [{ id: 'a1', action: 'x', seconds: 5 }] },
      { id: 's2', heading: 'EXT. B - NIGHT', shots: [{ id: 'b1', action: 'y', seconds: 4 }, { id: 'b2', action: 'z', seconds: 3 }] }
    ]
  }
  const films = { view: async () => twoScenes, shotList: () => '', setShotGuidance: () => {} }
  const exe = path.join(resDir, 'blender-exe')
  fs.writeFileSync(exe, 'exe')
  let spawnArgs = null
  const b = new Blender({
    dataDir,
    resourcesDir: resDir,
    films: () => films,
    characters: () => [],
    getExe: () => exe,
    saveExe: () => {},
    spawnImpl: (e, args) => {
      spawnArgs = args
      const c = new EventEmitter()
      c.stdout = new EventEmitter()
      c.stderr = new EventEmitter()
      setImmediate(() => c.emit('close', 0))
      return c
    }
  })
  const exp = await b.exportFilm('f2', { scenes: ['s2'], split: true })
  assert.equal(exp.scenes, 1)
  assert.equal(exp.shots, 2)
  assert.deepEqual(exp.shotMap.map((s) => s.label), ['2.1', '2.2'], 'the film’s own numbering, not the subset’s')
  const bundled = JSON.parse(fs.readFileSync(path.join(exp.dir, 'film.json'), 'utf8'))
  assert.equal(bundled.scenes.length, 1)
  assert.equal(bundled.scenes[0].sceneNumber, 2, 'the script labels shots 2.x from this')
  assert.equal(JSON.parse(fs.readFileSync(path.join(exp.dir, 'bundle.json'), 'utf8')).split, true)
  await b.build(exp.dir, {})
  assert.ok(spawnArgs.includes('--split'), 'the build asks Blender for per-scene files')
  // no selection exports everything
  const all = await b.exportFilm('f2', {})
  assert.deepEqual(all.shotMap.map((s) => s.label), ['1.1', '2.1', '2.2'])
  const pickedShots = await b.exportFilm('f2', { shots: ['b2'] })
  assert.equal(pickedShots.scenes, 1)
  assert.equal(pickedShots.shots, 1)
  assert.deepEqual(pickedShots.shotMap.map((s) => s.label), ['2.2'], 'a shot-only selection keeps its original scene and shot number')
  const pickedBundle = JSON.parse(fs.readFileSync(path.join(pickedShots.dir, 'film.json'), 'utf8'))
  assert.equal(pickedBundle.scenes[0].shots[0].shotNumber, 2)
  await assert.rejects(() => b.exportFilm('f2', { shots: [] }), /Nothing to export/)
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('the exports watch attaches flagged clips by itself (the link add-on’s way home)', async () => {
  const dataDir = tmp()
  const resDir = tmp()
  fs.mkdirSync(path.join(resDir, 'blender'), { recursive: true })
  fs.writeFileSync(path.join(resDir, 'blender', 'previz_build.py'), '# script')
  const calls = []
  const films = { view: async () => film, shotList: () => '', setShotGuidance: (fid, sid, file) => calls.push([fid, sid, path.basename(file)]) }
  const b = new Blender({ dataDir, resourcesDir: resDir, films: () => films, characters: () => [], getExe: () => null })
  const exp = await b.exportFilm('film1')
  const events = []
  b.watchExports((e) => events.push(e))
  // the link add-on drops a clip and the flag in out/
  const outDir = path.join(exp.dir, 'out')
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(outDir, 'shot_1_1.mp4'), 'clip')
  fs.writeFileSync(path.join(outDir, 'shot_1_2.mp4'), 'clip')
  fs.writeFileSync(path.join(outDir, 'attach.json'), JSON.stringify({ filmId: 'film1' }))
  const until = Date.now() + 6000
  while (!calls.length && Date.now() < until) await new Promise((r) => setTimeout(r, 100))
  b.stopWatch()
  assert.deepEqual(calls, [['film1', 'sh1', 'shot_1_1.mp4'], ['film1', 'sh2', 'shot_1_2.mp4']], 'both clips attached to their shots')
  assert.equal(events[0]?.type, 'attached')
  assert.ok(!fs.existsSync(path.join(outDir, 'attach.json')), 'the flag is cleared')
  assert.equal(b.runs().length, 2, 'and the clips are runs too')
  fs.rmSync(dataDir, { recursive: true, force: true })
})

await ok('a manual render upload can attach directly to its film shot', () => {
  const dataDir = tmp()
  const sourceDir = tmp()
  const source = path.join(sourceDir, 'final-render.mov')
  fs.writeFileSync(source, 'render')
  const attached = []
  const films = {
    get: () => film,
    find: (f, shotId) => {
      for (const sc of f.scenes) {
        const sh = sc.shots.find((x) => x.id === shotId)
        if (sh) return { sc, sh }
      }
      throw new Error(`No shot ${shotId}.`)
    },
    setShotGuidance: (...args) => attached.push(args)
  }
  const b = new Blender({ dataDir, resourcesDir: tmp(), films: () => films })
  const r = b.importFile(source, '', { filmId: 'film1', shotId: 'sh1' })
  assert.equal(r.title, 'Bus Stop 1.1')
  assert.equal(r.label, '1.1')
  assert.equal(r.scene, 'INT. BUS STOP - DAY')
  assert.equal(r.action, 'Tess waits.')
  assert.equal(r.cameraNote, '35mm, static')
  assert.equal(r.camera.move, 'push')
  assert.ok(fs.existsSync(r.file))
  assert.notEqual(r.file, source, 'the upload is copied into the app data folder')
  assert.deepEqual(attached, [['film1', 'sh1', r.file]])
  assert.throws(() => b.importFile(source, '', { filmId: 'film1', shotId: 'missing' }), /No shot missing/)
  assert.equal(b.runs().length, 1, 'a bad target does not leave an unlinked import')
  fs.rmSync(dataDir, { recursive: true, force: true })
  fs.rmSync(sourceDir, { recursive: true, force: true })
})

console.log(`\n${n} ok`)
