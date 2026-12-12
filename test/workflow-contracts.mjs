import assert from 'node:assert/strict'
import fs from 'node:fs'

const read = (path) => fs.readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')
let exposed
const calls = []
globalThis.__preloadTestElectron = {
  contextBridge: { exposeInMainWorld: (name, value) => { assert.equal(name, 'ivstudio'); exposed = value } },
  ipcRenderer: {
    invoke: async (channel, ...args) => { calls.push([channel, ...args]); return { ok: true, value: true } },
    on: () => {},
    removeListener: () => {}
  },
  webUtils: { getPathForFile: (file) => file.path }
}
const preload = read('src/preload/index.js').replace("import { contextBridge, ipcRenderer, webUtils } from 'electron'", 'const { contextBridge, ipcRenderer, webUtils } = globalThis.__preloadTestElectron')
await import(`data:text/javascript;base64,${Buffer.from(preload).toString('base64')}`)
delete globalThis.__preloadTestElectron

assert.equal(await exposed.cloud.openMuse('film-b', 'scene-2'), true)
assert.equal(await exposed.cloud.museSaved('film-b', 'scene-2'), true)
assert.deepEqual(calls, [['muse:open', 'film-b', 'scene-2'], ['muse:saved', 'film-b', 'scene-2']])
for (const file of ['src/renderer/src/components/Director.jsx', 'src/renderer/src/components/Create.jsx']) {
  assert.ok(read(file).includes('openMuseWorkflow'), file)
  assert.ok(read(file).includes('openMuseBrowser'), file)
  assert.ok(read(file).includes('openMuseLocal'), file)
  assert.ok(!read(file).includes('window.ivstudio.cloud.openMuse'), file)
}
assert.ok(read('src/renderer/src/components/Director.jsx').includes('window.ivstudio.muse.saved'))
assert.equal(await exposed.muse.get({ filmId: 'film-b', sceneId: 'scene-2', shotId: 'shot-1' }), true)
assert.deepEqual(calls.at(-1), ['muse:workflow', { filmId: 'film-b', sceneId: 'scene-2', shotId: 'shot-1' }])
assert.equal(await exposed.muse.openBrowser({ filmId: 'film-b', sceneId: 'scene-2', shotId: 'shot-1' }), true)
assert.deepEqual(calls.at(-1), ['muse:browser', { filmId: 'film-b', sceneId: 'scene-2', shotId: 'shot-1' }])
assert.ok(read('src/main/index.js').includes("handle('muse:browser'"))
assert.equal(await exposed.muse.openLocal({ filmId: 'film-b', sceneId: 'scene-2', shotId: 'shot-1' }), true)
assert.deepEqual(calls.at(-1), ['muse:local', { filmId: 'film-b', sceneId: 'scene-2', shotId: 'shot-1' }])
assert.ok(read('src/main/index.js').includes("handle('muse:local'"))
console.log('ok  Director and Create open the offline editor through the actual preload API')

const main = read('src/main/index.js')
const guide = main.match(/const src = .*'guide', '([^']+\.pdf)'/)?.[1]
assert.ok(guide, 'the guide handler names its resource')
assert.ok(fs.existsSync(new URL(`../resources/guide/${guide}`, import.meta.url)), guide)
assert.ok(read('src/renderer/src/components/Tour.jsx').includes('catch((err) => notify?.(err.message))'))
assert.ok(read('src/renderer/src/components/Settings.jsx').includes('catch((err) => notify(err.message))'))
console.log(`ok  the guide handler points to the real ${guide} resource and both callers report failures`)

const productions = read('src/service/productions.js')
assert.ok(productions.includes('sceneId: sc.id, shotId: cur.id'))
const create = read('src/renderer/src/components/Create.jsx')
assert.ok(create.includes('if (sceneId) setFilmCtx'))
assert.ok(create.includes('if (!incomingRun) return\n    setFilmCtx(null)'))
const app = read('src/renderer/src/App.jsx')
assert.ok(app.includes('const openBlender = ({ filmId = null, sceneId = null } = {})'))
assert.equal(typeof exposed.muse.rebuildAll, 'function', 'preload exposes muse.rebuildAll')
const storyBuilder = read('src/renderer/src/components/StoryBuilder.jsx')
assert.ok(storyBuilder.includes('openBlender({ filmId, sceneId })'))
assert.ok(storyBuilder.includes('RebuildDirectorMenu') && storyBuilder.includes('rebuildAll'), 'Story Builder offers Rebuild Director for all scenes')
assert.ok(app.includes("['local-comfy', 'Local ComfyUI']") && app.includes("page === 'local-comfy'"), 'the sidebar and router expose the Local ComfyUI page')
for (const method of ['configure', 'install', 'syncModels', 'start', 'open', 'stop', 'reveal']) assert.equal(typeof exposed.designComfy[method], 'function', `preload exposes designComfy.${method}`)
for (const method of ['museCatalog', 'preflightMuse', 'prepareMuseSelection', 'onPreflight']) assert.equal(typeof exposed.renderQueue[method], 'function', `preload exposes renderQueue.${method}`)
const queuePage = read('src/renderer/src/components/OvernightQueue.jsx')
assert.ok(queuePage.includes('Muse Director') && queuePage.includes('rqueue-stats') && queuePage.includes('preflightMuse'), 'Render queue has Muse Director mode and the analytics dashboard')
for (const label of ['Edit Shot in ComfyUI', 'Edit Scene in ComfyUI', 'Local Muse Director', 'RunPod Muse Director']) assert.ok(storyBuilder.includes(label), `Story Builder offers ${label}`)
assert.ok(!storyBuilder.includes('openMuseWorkflow'), 'Story Builder opens ComfyUI directly instead of the old offline form buttons')
assert.ok(read('src/renderer/src/components/LookDev.jsx').includes('openBlender({ filmId,'))
assert.ok(read('src/renderer/src/components/Blender.jsx').includes('blenderIntent?.filmId === filmId'))
console.log('ok  film and scene identity survives Create and Blender handoffs')
