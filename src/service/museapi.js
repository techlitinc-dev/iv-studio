import { DIRECTOR_TYPE, TIMELINE_WIDGET, widgetValue } from './muse.js'

const VIRTUAL = new Set(['GetNode', 'SetNode', 'Reroute', 'PrimitiveNode'])
const PRIMITIVE = new Set(['PrimitiveBoolean', 'PrimitiveString', 'PrimitiveStringMultiline', 'PrimitiveInt', 'PrimitiveFloat'])
const clone = (value) => JSON.parse(JSON.stringify(value))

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

export function museGraphToApi(source, schemas) {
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
    let widgetIndex = 0
    const inputs = {}
    const takeWidget = (name, config) => {
      if (values && !Array.isArray(values) && Object.prototype.hasOwnProperty.call(values, name)) return values[name]
      if (!Array.isArray(values)) return config?.[1]?.default
      const raw = values[widgetIndex++]
      return Array.isArray(raw) && raw[0] === widgetIndex - 1 && raw.length === 2 ? raw[1] : raw
    }
    for (const name of names) {
      const config = input.required?.[name] || input.optional?.[name] || input.hidden?.[name]
      const socket = (node.inputs || []).find((entry) => entry.name === name && entry.link != null)
      if (node.type === DIRECTOR_TYPE && name === 'timeline_data') {
        widgetIndex = Math.max(widgetIndex, TIMELINE_WIDGET + 1)
        inputs[name] = widgetValue(node, TIMELINE_WIDGET)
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
      const objectWidget = values && !Array.isArray(values) && Object.prototype.hasOwnProperty.call(values, name)
      const guiWidget = (node.inputs || []).some((entry) => entry.name === name && entry.widget)
      const primitive = Array.isArray(config?.[0]) || ['INT', 'FLOAT', 'STRING', 'BOOLEAN'].includes(config?.[0]) || objectWidget || guiWidget
      const value = primitive ? takeWidget(name, config) : undefined
      if (value !== undefined) inputs[name] = value
      else if (config?.[1]?.default !== undefined) inputs[name] = config[1].default
      else if (input.required?.[name]) throw new Error(`${node.type} #${node.id} is missing its required “${name}” input.`)
    }
    if (node.type === DIRECTOR_TYPE) inputs.timeline_data = widgetValue(node, TIMELINE_WIDGET)
    api[String(node.id)] = { class_type: node.type, inputs, _meta: { title: node.title || node.properties?.['Node name for S&R'] || node.type } }
    visiting.delete(node.id)
  }

  const outputs = graph.nodes.filter((node) => node.mode !== 2 && node.mode !== 4 && schemas[node.type]?.output_node)
  if (!outputs.length) throw new Error('The active workflow has no output node. Add or enable a Video Combine, Save or Preview node.')
  for (const output of outputs) visit(output)
  return api
}
