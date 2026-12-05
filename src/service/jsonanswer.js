// Close a structured writer response after its last complete nested object. Used only when the caller
// explicitly allows a truncated answer to be salvaged; the result is marked _cut.
export function salvageJson(text) {
  const t = String(text || '').replace(/<think>[\s\S]*?<\/think>/gi, '')
  const start = t.indexOf('{')
  if (start < 0) return null
  const stack = []
  let inStr = false
  let esc = false
  let cut = null
  for (let i = start; i < t.length; i++) {
    const c = t[i]
    if (inStr) {
      if (esc) esc = false
      else if (c === '\\') esc = true
      else if (c === '"') inStr = false
      continue
    }
    if (c === '"') inStr = true
    else if (c === '{' || c === '[') stack.push(c)
    else if (c === '}' || c === ']') {
      stack.pop()
      if (!stack.length) break
      if (c === '}' && stack[stack.length - 1] === '[') cut = { at: i + 1, open: [...stack] }
    }
  }
  if (!cut) return null
  const close = cut.open.reverse().map((c) => (c === '{' ? '}' : ']')).join('')
  try {
    return { ...JSON.parse(t.slice(start, cut.at) + close), _cut: true }
  } catch {
    return null
  }
}
