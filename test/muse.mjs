// The Muse Director bridge's graph patching (src/service/muse.js): the example workflow's GUI graph, with the
// scene's shots as CUT segments, references attached, the speed LoRA pre-filled and character LoRAs chained.
//   node test/muse.mjs
import assert from 'node:assert/strict'
import { DMAD_LORA, buildSceneWorkflow, chainLoras, locateScene, patchDirector, segmentText, setSpeedLora } from '../src/service/muse.js'

let n = 0
const ok = (name, fn) => (fn(), n++, console.log('ok ', name))

const TIMELINE = JSON.stringify({
  characters: [null],
  chunks: [{ segments: [{ prompt: '', weight: 1, duration_hint: '7.5', speakerCharIdxs: [] }], style_line: '\n', overall_soundscape: '\n', non_diegetic_music: '\n' }],
  background: null,
  refVideos: [null, null, null],
  refAudios: [null, null, null]
})

// The spine the example carries: UNETLoader -> LoraLoaderModelOnly -> MuseModelRoute -> Director (model in).
const example = () => ({
  nodes: [
    { id: 1, type: 'UNETLoader', pos: [0, 0], inputs: [], outputs: [{ name: 'MODEL', type: 'MODEL', links: [1], slot_index: 0 }], widgets_values: ['m.safetensors', 'default'], properties: {} },
    { id: 2, type: 'LoraLoaderModelOnly', pos: [0, 120], inputs: [{ name: 'model', type: 'MODEL', link: 1 }], outputs: [{ name: 'MODEL', type: 'MODEL', links: [2], slot_index: 0 }], widgets_values: ['old_lora.safetensors', 1, 1], properties: {} },
    { id: 3, type: 'MuseModelRoute', pos: [0, 240], inputs: [{ name: 'model', type: 'MODEL', link: 2 }], outputs: [{ name: 'out', type: 'MODEL', links: [3], slot_index: 0 }], widgets_values: [true], properties: {} },
    { id: 4, type: 'MuseMinimaxDirectorV1_2', pos: [0, 360], inputs: [{ name: 'model', type: 'MODEL', link: 3 }], outputs: [], widgets_values: Array.from({ length: 31 }, (_, i) => (i === 26 ? TIMELINE : i)), properties: {} }
  ],
  links: [
    [1, 1, 0, 2, 0, 'MODEL'],
    [2, 2, 0, 3, 0, 'MODEL'],
    [3, 3, 0, 4, 0, 'MODEL']
  ]
})

const timelineOf = (g) => JSON.parse(g.nodes.find((x) => x.type === 'MuseMinimaxDirectorV1_2').widgets_values[26])

ok('segmentText: camera, action, then the spoken line', () => {
  assert.equal(segmentText({ camera: 'Wide, slow push in', action: 'Mara waits by the door.', speaker: 'Mara', line: 'Wait.' }), 'Wide, slow push in. Mara waits by the door. Mara: “Wait.”')
  assert.equal(segmentText({ action: 'Rain on the window.' }), 'Rain on the window.')
})

ok('patchDirector: shots become CUT segments, refs attach, background sets', () => {
  const g = example()
  patchDirector(g, {
    segments: [
      { prompt: 'Wide. Mara waits.', seconds: 6, speakers: [0] },
      { prompt: 'Close. She answers.', seconds: 4 }
    ],
    characters: [{ name: 'Mara', file: 'muse/f/s/mara.png' }],
    refVideos: [{ file: 'muse/f/s/s1.mp4', name: 'S1 previz' }],
    refAudios: [{ file: 'muse/f/s/line.wav', name: 'S2 line' }],
    background: 'muse/f/s/room.png'
  })
  const t = timelineOf(g)
  assert.equal(t.chunks.length, 1)
  assert.deepEqual(t.chunks[0].segments, [
    { prompt: 'Wide. Mara waits.', weight: 1, duration_hint: '6', speakerCharIdxs: [0] },
    { prompt: 'Close. She answers.', weight: 1, duration_hint: '4', speakerCharIdxs: [] }
  ])
  assert.equal(t.characters[0].file, 'muse/f/s/mara.png')
  assert.equal(t.refVideos[0].file, 'muse/f/s/s1.mp4')
  assert.equal(t.refAudios[0].name, 'S2 line')
  assert.equal(t.background.file, 'muse/f/s/room.png')
  // the node's other widgets are untouched
  const node = g.nodes.find((x) => x.type === 'MuseMinimaxDirectorV1_2')
  assert.equal(node.widgets_values[0], 0)
})

ok('setSpeedLora: every plain LoRA loader gets the DMAD file', () => {
  const g = example()
  setSpeedLora(g)
  assert.equal(g.nodes.find((x) => x.type === 'LoraLoaderModelOnly').widgets_values[0], DMAD_LORA)
})

ok('chainLoras: new loaders chain between the example loader and its old targets', () => {
  const g = example()
  chainLoras(g, [
    { name: 'loras/tess.safetensors', strength: 0.8 },
    { name: 'loras/night.safetensors', strength: 0.6 }
  ])
  const loaders = g.nodes.filter((x) => x.type === 'LoraLoaderModelOnly')
  assert.equal(loaders.length, 3)
  assert.deepEqual(loaders[1].widgets_values, ['loras/tess.safetensors', 0.8, 0.8])
  // walk the chain: node2 -> loaders[1] -> loaders[2] -> node3, and node3's input points at the last link
  const link = (id) => g.links.find((l) => l[0] === id)
  assert.equal(link(loaders[1].inputs[0].link)[1], 2)
  assert.equal(link(loaders[2].inputs[0].link)[1], loaders[1].id)
  const lastOut = loaders[2].outputs[0].links[0]
  assert.equal(link(lastOut)[3], 3)
  const route = g.nodes.find((x) => x.type === 'MuseModelRoute')
  assert.equal(route.inputs[0].link, lastOut)
  // ids are unique
  assert.equal(new Set(g.nodes.map((x) => x.id)).size, g.nodes.length)
  assert.equal(new Set(g.links.map((l) => l[0])).size, g.links.length)
})

ok('buildSceneWorkflow: everything at once, graph stays valid JSON', () => {
  const g = example()
  buildSceneWorkflow(g, {
    segments: [{ prompt: 'A', seconds: 5 }],
    characters: [{ name: 'Mara', file: 'm.png' }],
    loras: [
      { name: 'loras/tess.safetensors', strength: 0.8 },
      { name: 'loras/night.safetensors', strength: 0.6 }
    ]
  })
  const t = timelineOf(g)
  assert.equal(t.chunks[0].segments[0].duration_hint, '5')
  const loaders = g.nodes.filter((x) => x.type === 'LoraLoaderModelOnly')
  assert.deepEqual(loaders.map((x) => x.widgets_values), [
    [DMAD_LORA, 1, 1],
    ['loras/tess.safetensors', 0.8, 0.8],
    ['loras/night.safetensors', 0.6, 0.6]
  ])
  const link = (id) => g.links.find((l) => l[0] === id)
  assert.equal(link(loaders[1].inputs[0].link)[1], loaders[0].id)
  assert.equal(link(loaders[2].inputs[0].link)[1], loaders[1].id)
  const route = g.nodes.find((x) => x.type === 'MuseModelRoute')
  assert.equal(link(route.inputs[0].link)[1], loaders[2].id)
  assert.equal(new Set(g.links.map((l) => l[0])).size, g.links.length)
  JSON.parse(JSON.stringify(g))
})

const film = { id: 'f', scenes: [{ id: 'sc', shots: [{ id: 'sh' }] }] }
const located = await locateScene({ view: async (id) => (id === 'f' ? film : null) }, 'f', 'sc')
assert.equal(located.scene, film.scenes[0])
const shotLocated = await locateScene({ view: async () => film }, 'f', null, 'sh')
assert.equal(shotLocated.shot, film.scenes[0].shots[0])
await assert.rejects(() => locateScene({ view: async () => film }, 'f', 'missing'), /Scene not found/)
n++
console.log('ok  scene lookup awaits the asynchronous production view and resolves shots')

console.log(`\n${n} passed`)
