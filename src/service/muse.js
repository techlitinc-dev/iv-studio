// The Muse Minimax Director bridge (Techlit Studio scene -> a ready Director workflow in cloud ComfyUI).
// Pure graph patching on the workflow's GUI format (LiteGraph JSON): the example the pack ships, with the
// Director node's timeline widget filled from a scene's shots, reference images/videos/audio attached as staged
// input files, the speed LoRA pre-filled (DMAD 4-step, the app's tested pick) and character LoRAs chained in.
// RefMod characters are NOT injected here: the example has no RefMod nodes and a hand-built one can't be
// verified without a live ComfyUI, so the bridge reports them for the person to wire (see muse:open's notes).

export const MUSE_EXAMPLE_URL =
  'https://raw.githubusercontent.com/muse-collective-26/MiniMaxH3-Director-V1.2/5d0242d144944c7c9e388038a714b7a5045a7c92/workflows/muse_minimax_h3_director_V1.2.json'

// models.json's dmad entry, named as ComfyUI's LoraLoaderModelOnly lists it (relative to models/loras):
// the speed LoRA the app renders with, already on the cloud volume.
export const DMAD_LORA = 'MiniMax H3/Turbo/minimax_h3_DMAD_4step_full_lora_avg_rank_39_bf16.safetensors'

export const DIRECTOR_TYPE = 'MuseMinimaxDirectorV1_2'
// timeline_data's serializable widget index: 25 in ComfyUI v0.45.6+ (control_after_generate is serialize:false),
// 26 in older saves that still carry a "fixed"/"randomize" entry after seed.
export const TIMELINE_WIDGET = 25
const CONTROL_VALUES = new Set(['fixed', 'increment', 'decrement', 'randomize'])
const unwrap = (value, index) => (Array.isArray(value) && value[0] === index && value.length === 2 ? value[1] : value)

export const timelineWidgetIndex = (node) => {
  const values = node?.widgets_values
  if (Array.isArray(values) && values.length >= 27 && CONTROL_VALUES.has(unwrap(values[13], 13))) return 26
  return 25
}

export async function locateScene(productions, filmId, sceneId, shotId = null) {
  const film = await productions.view(filmId)
  if (!film) throw new Error('Film not found.')
  const scene = (film.scenes || []).find((sc) => sc.id === sceneId || (shotId && (sc.shots || []).some((sh) => sh.id === shotId)))
  if (!scene) throw new Error('Scene not found in this film. Reopen the project and try again.')
  const shot = shotId ? (scene.shots || []).find((sh) => sh.id === shotId) : null
  if (shotId && !shot) throw new Error('Shot not found in this scene. Reopen the project and try again.')
  return { film, scene, shot }
}

export const widgetValue = (node, index) => {
  if (index === TIMELINE_WIDGET) {
    if (node?.widgets_values_named && typeof node.widgets_values_named.timeline_data === 'string') return node.widgets_values_named.timeline_data
    return unwrap(node?.widgets_values?.[timelineWidgetIndex(node)], index)
  }
  return unwrap(node?.widgets_values?.[index], index)
}

export function setWidgetValue(node, index, value) {
  if (!Array.isArray(node.widgets_values)) node.widgets_values = []
  if (index === TIMELINE_WIDGET) {
    const at = timelineWidgetIndex(node)
    const current = node.widgets_values[at]
    node.widgets_values[at] = Array.isArray(current) && current[0] === at && current.length === 2 ? [at, value] : value
    if (node.widgets_values_named && typeof node.widgets_values_named === 'object') node.widgets_values_named.timeline_data = value
    return
  }
  const current = node.widgets_values[index]
  node.widgets_values[index] = Array.isArray(current) && current[0] === index && current.length === 2 ? [index, value] : value
  if (node.widgets_values_named && typeof node.widgets_values_named === 'object') {
    const keys = Object.keys(node.widgets_values_named)
    const aligned = keys.length === node.widgets_values.length
    const at = aligned ? index : index > 12 && 'control_after_generate' in node.widgets_values_named ? index + 1 : index
    const key = keys[at]
    if (key !== undefined && key !== 'control_after_generate') node.widgets_values_named[key] = value
  }
}

// A shot -> one CUT segment's prompt text: camera words, then the action, then the spoken line.
export const segmentText = (shot) =>
  [shot.camera && `${shot.camera}.`, shot.action, shot.line && `${shot.speaker ? `${shot.speaker}: ` : ''}“${shot.line}”`].filter(Boolean).join(' ')

const maxId = (graph) => Math.max(0, ...graph.nodes.map((n) => n.id || 0), ...graph.links.map((l) => l[0] || 0))

// Fills the Director node's timeline: one segment per shot (the scene's CUTs), character slots from the staged
// face pictures, previz clips as reference videos, voice lines as reference audios, the location picture as the
// background. Staged names are what ComfyUI's input folder knows the files by (uploaded under muse/<film>/<scene>).
export function patchDirector(graph, { segments, characters = [], refVideos = [], refAudios = [], background = null }) {
  const node = graph.nodes.find((n) => n.type === DIRECTOR_TYPE)
  if (!node) throw new Error('The Director workflow has no MuseMinimaxDirector node.')
  const t = JSON.parse(widgetValue(node, TIMELINE_WIDGET) || '{}')
  t.characters = characters.map((c) => ({
    name: c.name,
    file: c.file,
    description: c.description || '',
    ...(c.retention ? { retention: c.retention } : {})
  }))
  const bg = typeof background === 'string' ? { file: background } : background
  t.background = bg?.file ? { file: bg.file, description: bg.description || '' } : null
  t.refVideos = refVideos.map((v) => ({ file: v.file, name: v.name || '', description: v.description || '', ...(v.retention ? { retention: v.retention } : {}) }))
  t.refAudios = refAudios.map((a) => ({ file: a.file, name: a.name || '', description: a.description || '', ...(a.retention ? { retention: a.retention } : {}) }))
  const prev = (t.chunks && t.chunks[0]) || {}
  t.chunks = [
    {
      segments: segments.map((s) => ({ prompt: s.prompt, weight: 1, duration_hint: String(s.seconds ?? 7.5), speakerCharIdxs: s.speakers || [] })),
      prompt_gen_enabled: false,
      prompt_gen_brief: '',
      prompt_gen_draft_text: '',
      prompt_gen_committed_text: '',
      style_line: prev.style_line ?? '\n',
      overall_soundscape: prev.overall_soundscape ?? '\n',
      non_diegetic_music: prev.non_diegetic_music ?? '\n'
    }
  ]
  setWidgetValue(node, TIMELINE_WIDGET, JSON.stringify(t))
  return graph
}

// The speed LoRA slot on the example's own loaders. Call before chainLoras adds character loaders.
export function setSpeedLora(graph, name = DMAD_LORA) {
  for (const n of graph.nodes) {
    if (n.type === 'LoraLoaderModelOnly' && Array.isArray(n.widgets_values)) setWidgetValue(n, 0, name)
  }
  return graph
}

// One normalized key for a LoRA path so "MiniMax H3\tess\x.safetensors", "loras/MiniMax H3/tess/x.safetensors"
// and case differences across ComfyUI installs don't load the same file twice.
export const loraKey = (name) => String(name || '').replace(/\\/g, '/').replace(/^loras\//i, '').replace(/^\/+|\/+$/g, '').toLowerCase()
const loraBase = (name) => String(name || '').replace(/\\/g, '/').split('/').pop().toLowerCase()

// Character, bible and style LoRAs, chained in after the example's own speed loader in Create's order: each new
// LoraLoaderModelOnly sits between the previous loader and wherever its MODEL output went, so the Director ends
// up with every LoRA applied. Both ends of every moved link are rewritten (LiteGraph keeps the link id on the
// input side too). LoRAs naming the speed loader again are skipped rather than applied twice.
export function chainLoras(graph, loras, { skip = [] } = {}) {
  const skipKeys = new Set(skip.flatMap((name) => [loraKey(name), loraBase(name)]).filter(Boolean))
  const list = (loras || []).filter((l) => l?.name && !skipKeys.has(loraKey(l.name)) && !skipKeys.has(loraBase(l.name)))
  if (!list.length) return graph
  const first = graph.nodes.find((n) => n.type === 'LoraLoaderModelOnly')
  if (!first) throw new Error('The Director workflow has no LoRA loader to chain from.')
  let id = maxId(graph)
  const moved = graph.links.filter((l) => l[1] === first.id && l[2] === 0)
  graph.links = graph.links.filter((l) => !moved.includes(l))
  first.outputs[0].links = []
  let prev = first
  for (const l of list) {
    const name = String(l.name).replace(/\\/g, '/').replace(/^loras\//i, '')
    const num = Number(l.strength)
    const strength = Number.isFinite(num) ? num : 0.8
    id += 1
    const node = {
      id,
      type: 'LoraLoaderModelOnly',
      title: `LoRA · ${name.split('/').pop()}`,
      pos: [prev.pos[0], (prev.pos[1] || 0) + 140],
      size: Array.isArray(prev.size) ? [...prev.size] : [420, 100],
      inputs: [{ name: 'model', type: 'MODEL', link: null }],
      outputs: [{ name: 'MODEL', type: 'MODEL', links: [], slot_index: 0 }],
      widgets_values: [name, strength],
      widgets_values_named: { lora_name: name, strength_model: strength },
      properties: { 'Node name for S&R': 'LoraLoaderModelOnly' }
    }
    graph.nodes.push(node)
    id += 1
    const inLink = [id, prev.id, 0, node.id, 0, 'MODEL']
    graph.links.push(inLink)
    node.inputs[0].link = id
    prev.outputs[0].links = [id]
    prev = node
  }
  for (const m of moved) {
    id += 1
    const link = [id, prev.id, 0, m[3], m[4], 'MODEL']
    graph.links.push(link)
    prev.outputs[0].links.push(id)
    const dst = graph.nodes.find((n) => n.id === m[3])
    const input = dst && dst.inputs.find((i) => i.link === m[0])
    if (input) input.link = id
  }
  return graph
}

// The whole patch, in order.
export function buildSceneWorkflow(graph, bundle) {
  const speedLora = bundle.speedLora || DMAD_LORA
  setSpeedLora(graph, speedLora)
  chainLoras(graph, bundle.loras || [], { skip: [speedLora] })
  patchDirector(graph, bundle)
  return graph
}
