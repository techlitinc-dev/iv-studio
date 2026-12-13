// Pure Create form helpers, shared by the window (Create's approval gate) and the service (createmem.js,
// createsetups.js, savedshots.js). No Node imports: the window bundles this file directly.
export const KINDS = ['video', 'image']
const DROP = ['projectId', 'projectName', 'voiceItem']
const MAX_BYTES = 256 * 1024

export function check(kind) {
  if (!KINDS.includes(kind)) throw new Error(`Unknown side "${kind}": use video or image.`)
}

// A plain copy of a form without the passing details; media keep only their kind and file (and soft mouth).
export function cleanForm(form) {
  const f = JSON.parse(JSON.stringify(form || {}))
  for (const k of DROP) delete f[k]
  if (Array.isArray(f.media)) f.media = f.media.filter((m) => m?.path || m?.file).map((m) => ({ kind: m.kind, path: m.path || m.file, ...(m.softMouth ? { softMouth: true } : {}), ...(m.previs ? { previs: true } : {}) }))
  if (Array.isArray(f.refs)) f.refs = f.refs.filter(Boolean).map((r) => (typeof r === 'string' ? r : { ...r, info: undefined }))
  if (JSON.stringify(f).length > MAX_BYTES) throw new Error('That setup is too large to keep.')
  return f
}
