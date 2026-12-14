// Pure Create form helpers, shared by the window (Create's approval gate) and the service (createmem.js,
// createsetups.js, savedshots.js). No Node imports: the window bundles this file directly.
export const KINDS = ['video', 'image']
const DROP = ['projectId', 'projectName', 'voiceItem']
const MAX_BYTES = 256 * 1024

export function check(kind) {
  if (!KINDS.includes(kind)) throw new Error(`Unknown side "${kind}": use video or image.`)
}

// A plain copy of a form without the passing details; media keep their kind, file, role and previs/soft-mouth flags.
export function cleanForm(form) {
  const f = JSON.parse(JSON.stringify(form || {}))
  for (const k of DROP) delete f[k]
  if (Array.isArray(f.media)) f.media = f.media.filter((m) => m?.path || m?.file).map((m) => ({ kind: m.kind, path: m.path || m.file, ...(m.softMouth ? { softMouth: true } : {}), ...(m.previs ? { previs: true } : {}), ...(m.role ? { role: m.role } : {}), ...(m.roleHint ? { roleHint: m.roleHint } : {}), ...(m.lookdev ? { lookdev: m.lookdev } : {}) }))
  if (Array.isArray(f.refmods)) f.refmods = f.refmods.filter((m) => m?.name).map((m) => ({ name: m.name, strength: Number(m.strength ?? 1), copies: m.copies ?? 1, ...(m.role ? { role: m.role } : {}), ...(m.note ? { note: String(m.note) } : {}) }))
  if (Array.isArray(f.refs)) f.refs = f.refs.filter(Boolean).map((r) => (typeof r === 'string' ? r : { ...r, info: undefined }))
  if (JSON.stringify(f).length > MAX_BYTES) throw new Error('That setup is too large to keep.')
  return f
}
