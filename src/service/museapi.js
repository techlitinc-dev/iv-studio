import { DIRECTOR_TYPE, TIMELINE_WIDGET, timelineWidgetIndex, widgetValue } from './muse.js'
import { modelFileMap, modelOptions, resolveModel } from './setup.js'

const VIRTUAL = new Set(['GetNode', 'SetNode', 'Reroute', 'PrimitiveNode'])
const PRIMITIVE = new Set(['PrimitiveBoolean', 'PrimitiveString', 'PrimitiveStringMultiline', 'PrimitiveInt', 'PrimitiveFloat'])
const CONTROL_VALUES = new Set(['fixed', 'increment', 'decrement', 'randomize'])
const MODEL_FILE = /\.(safetensors|gguf|sft|pth|pt|ckpt|bin)$/i
const clone = (value) => JSON.parse(JSON.stringify(value))
const slash = (value) => String(value).replace(/\\/g, '/')
const base = (value) => slash(value).split('/').pop()

const optionsOf = (def) => (Array.isArray(def?.[0]) ? def[0] : def?.[0] === 'COMBO' && Array.isArray(def?.[1]?.options) ? def[1].options : null)

// Every model file name the target ComfyUI lists, mapped to the exact string its loader expects: Techlit Studio's
// manifest builds first (including accepted variants like int4 in place of nvfp4), then each loader's own list by
// full relative path and unambiguous file name (GitHub #29).
export function museModelFileMap(manifest, schemas, chosen = {}) {
  const map = manifest ? modelFileMap(manifest, schemas, chosen) : {}
  // The Director template names the fp16 video VAE and NVFP4 text encoder (training builds). When the target
  // doesn't have that exact file, use the required model for the same loader whose accept pattern covers it
  // (the int8 video VAE and int4 text encoder the cloud already downloads at setup).
  for (const m of manifest?.models || []) {
    if (map[m.match] || !m.loader) continue
    const opts = modelOptions(schemas, m) || []
    const standin = manifest.models.find((other) => !other.optional && other.id !== m.id && other.loader === m.loader && (other.accept || []).some((re) => new RegExp(re, 'i').test(base(m.match))) && resolveModel(other, opts))
    if (standin) {
      const r = resolveModel(standin, opts)
      if (r) map[m.match] = r.file
    }
  }
  const seen = new Map()
  const ambiguous = new Set()
  const add = (key, value) => {
    if (!key) return
    if (seen.has(key) && seen.get(key) !== value) ambiguous.add(key)
    else seen.set(key, value)
  }
  for (const spec of Object.values(schemas || {})) {
    for (const section of ['required', 'optional']) {
      for (const def of Object.values(spec?.input?.[section] || {})) {
        for (const opt of optionsOf(def) || []) {
          if (typeof opt !== 'string' || !MODEL_FILE.test(opt)) continue
          add(slash(opt), opt)
          add(base(opt), opt)
        }
      }
    }
  }
  for (const [key, value] of seen) if (!ambiguous.has(key) && !(key in map)) map[key] = value
  return map
}

const remapName = (value, map) => {
  if (typeof value !== 'string' || !MODEL_FILE.test(value)) return value
  const rel = slash(value).replace(/^loras\//, '')
  return map[value] ?? map[rel] ?? map[base(value)] ?? value
}

// Rewrites an API prompt's model file inputs to the names the target ComfyUI lists.
export function remapMuseModels(prompt, schemas, { manifest, chosen = {} } = {}) {
  const map = museModelFileMap(manifest, schemas, chosen)
  for (const node of Object.values(prompt || {})) {
    for (const [k, v] of Object.entries(node?.inputs || {})) {
      const to = remapName(v, map)
      if (to !== v) node.inputs[k] = to
    }
  }
  return prompt
}

// The same for a GUI workflow about to open in ComfyUI's browser canvas, so its loader widgets don't show red
// and ComfyUI's validator accepts it. ComfyUI validates both sides of a LazySwitchKJ even when off: when a
// constant switch's unused side names models this ComfyUI doesn't have, wire the active side straight through
// and drop the dead branch (a switch whose two models are both present is left alone).
export function remapMuseGuiModels(graph, schemas, { manifest, chosen = {} } = {}) {
  if (!Array.isArray(graph?.nodes) || !Array.isArray(graph?.links)) return graph
  const map = museModelFileMap(manifest, schemas, chosen)
  const byId = new Map(graph.nodes.map((n) => [n.id, n]))
  const links = new Map(graph.links.map((l) => [l[0], l]))
  const linkedFrom = (node, name) => {
    const inp = (node.inputs || []).find((i) => i.name === name)
    return inp && inp.link != null ? links.get(inp.link) : null
  }
  const optionsFor = (type, name) => {
    const spec = schemas[type]?.input || {}
    return optionsOf(spec.required?.[name] || spec.optional?.[name])
  }
  const availableLoader = (node) => {
    if (!node) return false
    const required = schemas[node.type]?.input?.required || {}
    const named = node.widgets_values_named && typeof node.widgets_values_named === 'object' ? node.widgets_values_named : null
    if (named) {
      for (const [k, v] of Object.entries(named)) {
        const opts = optionsFor(node.type, k)
        if (opts && required[k] && !opts.includes(remapName(v, map))) return false
      }
      return true
    }
    // A workflow last saved by ComfyUI's own frontend has positional widgets_values only.
    const combos = Object.keys(required).map((k) => optionsFor(node.type, k)).filter(Boolean)
    if (!combos.length || !Array.isArray(node.widgets_values)) return true
    return !node.widgets_values.some((v) => typeof v === 'string' && MODEL_FILE.test(v) && !combos.some((opts) => opts.includes(remapName(v, map))))
  }
  const realSource = (nodeId, slot, seen = new Set()) => {
    const n = byId.get(nodeId)
    if (!n || seen.has(n.id)) return { nodeId, slot, node: n }
    if (n.type !== 'GetNode' && n.type !== 'SetNode') return { nodeId, slot, node: n }
    seen.add(n.id)
    let l = null
    if (n.type === 'GetNode') {
      const setter = graph.nodes.find((x) => x.type === 'SetNode' && widgetName(x) === widgetName(n))
      l = setter && linkedFrom(setter, setter.inputs?.[0]?.name)
    } else {
      l = linkedFrom(n, n.inputs?.[0]?.name)
    }
    return l ? realSource(l[1], l[2], seen) : { nodeId, slot, node: n }
  }

  for (const sw of [...graph.nodes]) {
    if (sw.type !== 'LazySwitchKJ') continue
    const switchInput = (sw.inputs || []).find((i) => i.name === 'switch')
    if (switchInput?.link != null) continue
    const on = Boolean(sw.widgets_values_named?.switch ?? widgetValue(sw, 0))
    const active = linkedFrom(sw, on ? 'on_true' : 'on_false')
    const inactive = linkedFrom(sw, on ? 'on_false' : 'on_true')
    if (!active || !inactive) continue
    if (availableLoader(realSource(inactive[1], inactive[2]).node)) continue
    const src = realSource(active[1], active[2])
    const moved = graph.links.filter((l) => l[1] === sw.id)
    for (const l of moved) {
      l[1] = src.nodeId
      l[2] = src.slot
    }
    const out = src.node?.outputs?.[src.slot]
    if (out) out.links = [...new Set([...(out.links || []).filter((id) => links.get(id)?.[1] === src.nodeId), ...moved.map((l) => l[0])])]
    for (const l of graph.links.filter((x) => x[1] === sw.id || x[3] === sw.id)) {
      links.delete(l[0])
      const up = byId.get(l[1])
      const upOut = up?.outputs?.[l[2]]
      if (upOut?.links) upOut.links = upOut.links.filter((x) => x !== l[0])
    }
    graph.links = graph.links.filter((l) => l[1] !== sw.id && l[3] !== sw.id)
    for (const inp of sw.inputs || []) inp.link = null
    byId.delete(sw.id)
    graph.nodes = graph.nodes.filter((n) => n.id !== sw.id)

    const prune = (id, seen = new Set()) => {
      const n = byId.get(id)
      if (!n || seen.has(id) || n.id === src.nodeId) return
      seen.add(id)
      for (const inp of [...(n.inputs || [])]) {
        if (inp.link == null) continue
        const l = links.get(inp.link)
        inp.link = null
        if (l) {
          links.delete(l[0])
          graph.links = graph.links.filter((x) => x[0] !== l[0])
          const up = byId.get(l[1])
          const upOut = up?.outputs?.[l[2]]
          if (upOut?.links) upOut.links = upOut.links.filter((x) => x !== l[0])
          prune(l[1], seen)
        }
      }
      const used = graph.links.some((l) => l[1] === id)
      const isOutput = !!schemas[n.type]?.output_node
      const isReadSetter = n.type === 'SetNode' && graph.nodes.some((x) => x.type === 'GetNode' && widgetName(x) === widgetName(n))
      if (!used && !isOutput && !isReadSetter) {
        const setter = n.type === 'GetNode' ? graph.nodes.find((x) => x.type === 'SetNode' && widgetName(x) === widgetName(n)) : null
        byId.delete(id)
        graph.nodes = graph.nodes.filter((x) => x.id !== id)
        if (setter) prune(setter.id, seen)
      }
    }
    prune(inactive[1])
  }

  for (const node of graph.nodes) {
    const spec = schemas[node.type]?.input
    const named = node.widgets_values_named && typeof node.widgets_values_named === 'object' ? node.widgets_values_named : null
    if (named) {
      for (const [k, v] of Object.entries(named)) {
        const to = remapName(v, map)
        const opts = optionsFor(node.type, k)
        const optSpec = spec?.optional?.[k]
        named[k] = opts && !spec?.required?.[k] && !opts.includes(to) ? (optSpec?.[1]?.default ?? opts[0]) : to
      }
    }
    // ComfyUI v0.45.6 restores widgets positionally unless Comfy.Workflow.NamedValuesRestore is on, and skips
    // widgets with serialize:false (notably control_after_generate). Rebuild the positional array in the exact
    // serializable widget order from the node's schema so timeline_data never lands on shift_audio.
    if (spec && Array.isArray(node.widgets_values)) {
      const { input, names } = orderedInputs(schemas[node.type])
      const oldValues = node.widgets_values
      let cursor = 0
      const readOld = () => {
        const raw = oldValues[cursor++]
        return Array.isArray(raw) && raw[0] === cursor - 1 && raw.length === 2 ? raw[1] : raw
      }
      const nextValues = []
      for (const name of names) {
        const def = input.required?.[name] || input.optional?.[name] || input.hidden?.[name]
        const type = def?.[0]
        const isWidget = Array.isArray(type) || type === 'COMBO' || (['INT', 'FLOAT', 'STRING', 'BOOLEAN'].includes(type) && !def?.[1]?.forceInput)
        if (!isWidget) continue
        if (name === 'seed_hunt' && CONTROL_VALUES.has(oldValues[cursor])) cursor++
        const old = readOld()
        const value = named && Object.hasOwn(named, name) ? named[name] : old !== undefined ? old : def?.[1]?.default
        nextValues.push(remapName(value, map))
      }
      if (nextValues.length) node.widgets_values = nextValues
    } else if (Array.isArray(node.widgets_values)) {
      node.widgets_values = node.widgets_values.map((v) => remapName(v, map))
    }
  }
  return graph
}

function widgetName(node) {
  const values = node.widgets_values
  if (Array.isArray(values)) return String(widgetValue(node, 0) || '')
  return String(values?.name || values?.constant || values?.value || Object.values(values || {})[0] || '')
}

function orderedInputs(info) {
  const input = info?.input || {}
  const names = []
  for (const section of ['required', 'optional', 'hidden']) {
    const fields = input[section] || {}
    const order = info.input_order?.[section] || Object.keys(fields)
    for (const name of order) if (fields[name] && !names.includes(name)) names.push(name)
    for (const name of Object.keys(fields)) if (!names.includes(name)) names.push(name)
  }
  return { input, names }
}

export function museGraphToApi(source, schemas, { manifest, chosen = {} } = {}) {
  if (!Array.isArray(source?.nodes) || !Array.isArray(source?.links)) throw new Error('The Director workflow is not a ComfyUI GUI graph.')
  const graph = clone(source)
  const nodes = new Map(graph.nodes.map((node) => [node.id, node]))
  const links = new Map(graph.links.map((link) => [link[0], link]))
  const setters = new Map(graph.nodes.filter((node) => node.type === 'SetNode').map((node) => [widgetName(node), node]))
  const api = {}
  const visiting = new Set()

  const firstLinked = (node, type = null) => {
    const inputs = node.inputs || []
    return inputs.find((input) => input.link != null && (!type || input.type === type || input.type === '*' || type === '*')) || inputs.find((input) => input.link != null)
  }

  const resolve = (node, outputSlot = 0, stack = []) => {
    if (!node) throw new Error('A workflow link points to a missing node.')
    if (stack.includes(node.id)) throw new Error(`The workflow has a circular virtual-node route at ${node.type} #${node.id}.`)
    if (PRIMITIVE.has(node.type)) return { constant: widgetValue(node, 0) }
    if (node.type === 'GetNode') {
      const setter = setters.get(widgetName(node))
      if (!setter) throw new Error(`GetNode “${widgetName(node)}” has no matching SetNode.`)
      return resolve(setter, 0, [...stack, node.id])
    }
    if (node.type === 'SetNode') {
      const input = firstLinked(node)
      if (!input) throw new Error(`SetNode “${widgetName(node)}” has no connected input.`)
      return follow(node, input, [...stack, node.id])
    }
    if (node.mode === 2 || node.mode === 4 || VIRTUAL.has(node.type)) {
      const type = node.outputs?.[outputSlot]?.type
      const input = firstLinked(node, type)
      if (!input) throw new Error(`Bypassed ${node.type} #${node.id} has no input that can carry ${type || 'its output'}.`)
      return follow(node, input, [...stack, node.id])
    }
    return { node, outputSlot }
  }

  const follow = (target, input, stack = []) => {
    const link = links.get(input.link)
    if (!link) throw new Error(`${target.type} #${target.id} has a missing link at ${input.name}.`)
    return resolve(nodes.get(link[1]), link[2], stack)
  }

  const visit = (node) => {
    if (api[String(node.id)] || visiting.has(node.id)) return
    const info = schemas[node.type]
    if (!info) throw new Error(`RunPod is missing the ${node.type} node used by this workflow.`)
    visiting.add(node.id)
    const { input, names } = orderedInputs(info)
    const values = node.widgets_values
    const named = node.widgets_values_named && typeof node.widgets_values_named === 'object' ? node.widgets_values_named : null
    const readWidget = (name, index, fallback) => {
      if (named && Object.prototype.hasOwnProperty.call(named, name)) return named[name]
      if (values && !Array.isArray(values) && Object.prototype.hasOwnProperty.call(values, name)) return values[name]
      if (!Array.isArray(values)) return fallback
      const raw = values[index]
      return Array.isArray(raw) && raw[0] === index && raw.length === 2 ? raw[1] : raw
    }
    const timelineAt = node.type === DIRECTOR_TYPE ? timelineWidgetIndex(node) : TIMELINE_WIDGET
    const directorTimeline = node.type === DIRECTOR_TYPE ? readWidget('timeline_data', timelineAt, '{}') : null
    let widgetIndex = 0
    const inputs = {}
    const takeWidget = (name, config) => {
      if (named && Object.prototype.hasOwnProperty.call(named, name)) return named[name]
      if (values && !Array.isArray(values) && Object.prototype.hasOwnProperty.call(values, name)) return values[name]
      if (!Array.isArray(values)) return config?.[1]?.default
      const raw = values[widgetIndex++]
      return Array.isArray(raw) && raw[0] === widgetIndex - 1 && raw.length === 2 ? raw[1] : raw
    }
    for (const name of names) {
      const config = input.required?.[name] || input.optional?.[name] || input.hidden?.[name]
      let socket = (node.inputs || []).find((entry) => entry.name === name && entry.link != null)
      if (node.type === 'LazySwitchKJ' && (name === 'on_false' || name === 'on_true')) {
        const on = Boolean(inputs.switch ?? readWidget('switch', 0, false))
        const wantName = on ? 'on_true' : 'on_false'
        const wanted = (node.inputs || []).find((entry) => entry.name === wantName && entry.link != null)
        if (wanted && name !== wantName) continue
        if (!wanted && !socket) throw new Error(`LazySwitchKJ #${node.id} has no connected input.`)
      }
      if (node.type === DIRECTOR_TYPE && name === 'timeline_data') {
        widgetIndex = Math.max(widgetIndex, timelineAt + 1)
        inputs[name] = directorTimeline
        continue
      }
      if (socket) {
        const resolved = follow(node, socket)
        if (resolved.constant !== undefined) inputs[name] = resolved.constant
        else {
          visit(resolved.node)
          inputs[name] = [String(resolved.node.id), resolved.outputSlot]
        }
        continue
      }
      const objectWidget = (named && Object.prototype.hasOwnProperty.call(named, name)) || (values && !Array.isArray(values) && Object.prototype.hasOwnProperty.call(values, name))
      const guiWidget = (node.inputs || []).some((entry) => entry.name === name && entry.widget)
      const opts = optionsOf(config)
      const primitive = !!opts || ['INT', 'FLOAT', 'STRING', 'BOOLEAN'].includes(config?.[0]) || objectWidget || guiWidget
      let value = primitive ? takeWidget(name, config) : undefined
      if (!named && name === 'seed' && CONTROL_VALUES.has(values?.[widgetIndex])) widgetIndex++
      // An optional combo saved before a file was on this ComfyUI (e.g. a preview VAE in vae_approx) must not
      // fail validation against today's list: fall back to the node's own default.
      if (opts && value !== undefined && !opts.includes(value) && !input.required?.[name]) value = config?.[1]?.default ?? opts[0]
      if (value !== undefined) inputs[name] = value
      else if (config?.[1]?.default !== undefined) inputs[name] = config[1].default
      else if (input.required?.[name]) throw new Error(`${node.type} #${node.id} is missing its required “${name}” input.`)
    }
    if (node.type === DIRECTOR_TYPE) inputs.timeline_data = directorTimeline
    api[String(node.id)] = { class_type: node.type, inputs, _meta: { title: node.title || node.properties?.['Node name for S&R'] || node.type } }
    visiting.delete(node.id)
  }

  const outputs = graph.nodes.filter((node) => node.mode !== 2 && node.mode !== 4 && schemas[node.type]?.output_node)
  if (!outputs.length) throw new Error('The active workflow has no output node. Add or enable a Video Combine, Save or Preview node.')
  for (const output of outputs) visit(output)
  return remapMuseModels(api, schemas, { manifest, chosen })
}
