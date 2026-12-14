// The Shot Look Brief: one pure, browser-safe description of everything a shot is built from — reference
// pictures and their roles, guiding/previz videos, audio, RefMods, the full LoRA stack (Pika adapter, character
// LoRA, character-bible LoRAs and shot LoRAs), the trigger-word ledger, and the Subject merge map that gives
// every person one identity owner. Shared by LookDev, Create, preflight and the overnight render queue so
// Hermes directs from what is actually attached and deterministic code checks what must never change.

export const PICTURE_ROLES = [
  ['auto', 'Auto'],
  ['face', 'Face / identity'],
  ['wardrobe', 'Wardrobe'],
  ['environment', 'Environment'],
  ['prop', 'Prop'],
  ['light_palette', 'Light & palette'],
  ['style', 'Style']
]
export const REFMOD_ROLES = [
  ['auto', 'Auto'],
  ['character', 'Character'],
  ['place', 'Place'],
  ['voice', 'Voice'],
  ['style', 'Style'],
  ['prop', 'Prop']
]
const PICTURE_ROLE_IDS = new Set([...PICTURE_ROLES.map(([id]) => id), 'previz_frame', 'look_frame', 'first_frame', 'last_frame', 'keyframe'])
const REFMOD_ROLE_IDS = new Set(REFMOD_ROLES.map(([id]) => id))

export const normName = (name) => String(name || '').replace(/\\/g, '/').toLowerCase()
const baseName = (name) => normName(name).split('/').pop().replace(/\.safetensors$/i, '')
const sameName = (a, b) => !!a && !!b && normName(a) === normName(b)

const recStem = (file) => normName(file).replace(/\.safetensors$/i, '').replace(/_(?:\d+|s\d+|pruned).*$/i, '')

export function categorizeLora(entry = {}, recommended = []) {
  const name = normName(entry.name)
  const base = name.split('/').pop()
  const tags = (entry.civitai?.tags || entry.tags || []).map((t) => String(t).toLowerCase())
  const rec = recommended.find((r) => normName(r.match) === base || base.startsWith(recStem(r.match))) || null
  let category = 'unknown'
  if (entry.source === 'character' || entry.source === 'bible') category = 'character'
  else if (rec?.id === 'rec-camera-motion' || /camera|fpv|orbit/.test(name)) category = 'camera'
  else if (rec?.id === 'rec-spatial-physics' || /physics|collision/.test(name)) category = 'physics'
  else if (rec?.id === 'rec-motion-repair' || /motion|walk|dance|fight|speech/.test(name)) category = 'motion'
  else if (rec?.id === 'rec-transformation' || /transform|morph/.test(name)) category = 'effect'
  else if (/turbo|lightning|fast|speed/.test(name) || tags.includes('turbo')) category = 'speed'
  else if (/turnaround|contact.?sheet|five_view/.test(name)) category = 'tool'
  else if (tags.includes('motion')) category = 'motion'
  else if (tags.includes('camera')) category = 'camera'
  else if (tags.includes('effect')) category = 'effect'
  else if (tags.includes('tool')) category = 'tool'
  else if (/character|person|face|girl|boy|woman|man|t3ss4/.test(name) && !tags.includes('style')) category = 'character'
  else if (tags.includes('style') || /style|noir|anime|painterly|cinematic|realism|look|film_look/.test(name)) category = 'style'
  return { category, recommended: rec }
}

export function collectLoraStack({ character = null, extraLoras = [], adapters = [], loraLibrary = [], recommended = [] } = {}) {
  const libList = Array.isArray(loraLibrary)
    ? loraLibrary
    : [
        ...Object.entries(loraLibrary?.files || {}).map(([name, f]) => ({ name, civitai: f?.civitai || null, prefs: loraLibrary?.prefs?.[name] || {} })),
        ...Object.entries(loraLibrary?.prefs || {}).filter(([name]) => !loraLibrary?.files?.[name]).map(([name, prefs]) => ({ name, prefs }))
      ]
  const libOf = (name) => libList.find((x) => sameName(x.name, name)) || null
  const out = []
  const seen = new Set()
  const push = (raw, source) => {
    if (!raw?.name) return
    const key = `${source}:${normName(raw.name)}`
    if (seen.has(key)) return
    seen.add(key)
    const lib = libOf(raw.name)
    const { category, recommended: rec } = categorizeLora({ ...lib, ...raw, source }, recommended)
    const prefs = lib?.prefs || {}
    const triggers = [...new Set((raw.triggers || prefs.triggers || lib?.civitai?.trainedWords || (rec?.trigger ? [rec.trigger] : []) || []).filter(Boolean).map(String))]
    out.push({
      name: raw.name,
      source,
      category,
      strength: Number(raw.strength ?? prefs.strength ?? rec?.strength ?? (source === 'pika' ? 1 : 0.8)),
      triggers: prefs.autoTrigger === false && source !== 'character' ? [] : triggers,
      viaChar: source === 'character' && !!character?.trigger,
      placement: rec?.id === 'rec-camera-motion' || rec?.id === 'rec-transformation' ? 'start' : 'any',
      worksInModes: rec?.works || null,
      use: rec?.use || 'shot',
      recommendedStrength: rec ? { value: rec.strength, how: rec.how } : null,
      note: rec?.what || lib?.civitai?.name || null
    })
  }
  for (const a of adapters) push(a, a.source || 'pika')
  if (character?.lora) {
    push({ name: character.lora, strength: character.strength ?? 0.8, triggers: character.trigger ? [character.trigger] : [] }, 'character')
    for (const l of character.models?.h3?.loras || []) push(l, 'bible')
  }
  for (const l of extraLoras) push(l, 'shot')
  return out
}

export function buildTriggerLedger(loras = []) {
  const rules = []
  for (const l of loras) {
    for (const phrase of l.triggers || []) {
      if (!rules.some((r) => r.phrase.toLowerCase() === phrase.toLowerCase())) rules.push({ name: l.name, phrase, placement: l.placement || 'any', viaChar: !!l.viaChar })
    }
  }
  return { rules }
}

export function applyTriggerLedger(prompt, ledger) {
  let out = String(prompt || '')
  const added = []
  for (const rule of ledger?.rules || []) {
    if (!rule.phrase || out.toLowerCase().includes(rule.phrase.toLowerCase())) continue
    added.push(rule.phrase)
    if (rule.placement === 'start') {
      out = /\[Shot 1\]\s*/.test(out) ? out.replace(/\[Shot 1\]\s*/, `[Shot 1] ${rule.phrase}. `) : `${rule.phrase}. ${out}`
    } else if (/\[Shot 1\]\s*/.test(out)) {
      out = out.replace(/\[Shot 1\]\s*/, `[Shot 1] ${rule.phrase}, `)
    } else {
      out = `${rule.phrase}, ${out}`
    }
  }
  return { prompt: out, added }
}

const cleanRole = (role, allowed) => (allowed.has(role) ? role : 'auto')

export function mediaLabels(media = [], mode = 'reference') {
  const n = { picture: 0, video: 0, audio: 0 }
  const label = { picture: 'Picture', video: 'Video', audio: 'Audio' }
  return (media || []).filter((m) => m && (m.file || m.path) && m.kind in n).map((m) => {
    const k = ++n[m.kind]
    const file = m.file || m.path
    const previs = m.kind === 'video' && (!!m.previs || /[\\/]previs[\\/][^\\/]+\.mp4$/i.test(String(file)))
    let role = m.role
    if (!role) {
      if (previs) role = 'previs'
      else if (m.lookdev || m.look) role = 'look_frame'
      else if (mode === 'frames') role = k === 1 ? 'first_frame' : 'last_frame'
      else if (mode === 'continue') role = m.kind === 'video' ? 'source' : 'last_frame'
      else role = 'auto'
    }
    const roleHint = m.roleHint || (previs
      ? 'grey previs video for camera trajectory and spatial blocking only (ignore grey geometry and lighting)'
      : role === 'look_frame'
        ? 'approved look development frame: final character appearance, environment, materials, lighting and colour palette'
        : role && role !== 'auto' && PICTURE_ROLE_IDS.has(role)
          ? `${role.replace(/_/g, ' ')} reference`
          : null)
    return { kind: m.kind, file, tag: `<${label[m.kind]} ${k}>`, index: k, role, roleHint, previs, softMouth: !!m.softMouth, lookdev: m.lookdev || null }
  })
}

export function refmodEntries({ character = null, refmods = [] } = {}) {
  const out = []
  if (character?.refmod && !character.lora) {
    out.push({ tag: '<RefMod 1>', name: character.refmod, source: 'character', role: 'character', note: character.name || '', strength: character.strength ?? 1, copies: 1 })
  }
  for (const m of refmods || []) {
    if (!m?.name || out.some((x) => sameName(x.name, m.name))) continue
    out.push({
      tag: `<RefMod ${out.length + 1}>`,
      name: m.name,
      source: 'shot',
      role: cleanRole(m.role, REFMOD_ROLE_IDS),
      note: String(m.note || '').trim(),
      strength: Number(m.strength ?? 1),
      copies: m.copies ?? 1
    })
  }
  return out
}

const RETENTION_LABEL = { 1: 'full', 0.7: 'partial', 0.4: 'style' }

export function buildShotLookBrief({ form = {}, film = null, characters = [], loraLibrary = [], recommended = [], adapters = [], lookDna = null } = {}) {
  const mode = form.mode || 'text'
  const engine = form.engine || 'h3'
  const variant = form.variant || 'h3'
  const media = mediaLabels(form.media || [], mode)
  const pictures = media.filter((m) => m.kind === 'picture')
  const videos = media.filter((m) => m.kind === 'video')
  const audios = media.filter((m) => m.kind === 'audio')
  const char = (form.character && form.character !== 'none' ? characters.find((c) => c.id === form.character) : null) || null
  const coStars = (form.with || []).map((id) => characters.find((c) => c.id === id)?.name).filter(Boolean)
  const loras = collectLoraStack({ character: char, extraLoras: form.extraLoras || [], adapters, loraLibrary, recommended })
  const refmods = engine === 'h3' ? refmodEntries({ character: char, refmods: form.refmods || [] }) : []
  const retention = RETENTION_LABEL[form.retention] || 'full'
  const leadHasModel = !!(char && (char.lora || char.refmod))

  const subjects = []
  const warnings = []
  if (char) {
    subjects.push({
      tag: '<Subject 1>',
      name: char.name,
      identityFrom: leadHasModel ? `{char} (${char.lora ? 'character LoRA' : 'character RefMod'})` : null,
      traitsFrom: [],
      excluded: []
    })
  }
  for (const p of pictures) {
    const role = p.role === 'auto' ? guessPictureRole(p) : p.role
    p.resolvedRole = role
    if (role === 'face' && subjects[0] && leadHasModel) {
      p.subject = 1
      p.duplicateIdentity = true
      subjects[0].traitsFrom.push(`${p.tag}: secondary angle or expression only (identity already from ${subjects[0].identityFrom})`)
      subjects[0].excluded.push(`${p.tag}: competing identity definition`)
      warnings.push(`${p.tag} shows ${char.name}, whose identity already comes from ${subjects[0].identityFrom}; use it only for a specific expression or angle, or remove it.`)
      continue
    }
    const needsSubject = !['light_palette', 'style'].includes(role) || p.lookdev
    if (needsSubject) {
      const n = subjects.length + 1
      p.subject = n
      const roleLabel = role === 'auto' ? 'reference' : role.replace(/_/g, ' ')
      subjects.push({
        tag: `<Subject ${n}>`,
        name: p.lookdev?.label || `${roleLabel} from ${p.tag}`,
        identityFrom: `${p.tag} (${roleLabel})`,
        traitsFrom: [],
        excluded: ['face', 'wardrobe'].includes(role) ? [`${p.tag}: background, place, lighting, framing and pose`] : []
      })
      if (['face', 'wardrobe'].includes(role)) warnings.push(`${p.tag} (${roleLabel}): keep only the person/wardrobe; describe the scene's own place and light unless the shot asks for this picture's place.`)
    } else if (subjects[0]) {
      subjects[0].traitsFrom.push(`${p.tag}: ${role.replace(/_/g, ' ')}`)
    }
  }
  for (const r of refmods) {
    const role = r.role === 'auto' ? guessRefmodRole(r) : r.role
    r.resolvedRole = role
    if (r.source === 'character') {
      if (subjects[0]) subjects[0].identityFrom = `{char} (${r.tag})`
      continue
    }
    const n = subjects.length + 1
    subjects.push({
      tag: `<Subject ${n}>`,
      name: r.note || `${role === 'auto' ? 'reference' : role} from ${r.tag}`,
      identityFrom: `${r.tag} (${role})`,
      traitsFrom: [],
      excluded: []
    })
  }

  const lookbook = film?.look?.lookbook?.fields || film?.look?.fields || null
  return {
    version: 2,
    engine,
    variant,
    mode,
    film: film ? { aspect: film.aspect || form.aspect || '16:9', lookNotes: film.look?.notes || '', lookbook } : { aspect: form.aspect || '16:9', lookNotes: '', lookbook: null },
    anchors: {
      hasPreviz: videos.some((v) => v.previs),
      hasGuidance: videos.some((v) => !v.previs && v.role !== 'source'),
      hasSourceVideo: videos.some((v) => v.role === 'source'),
      hasLookdev: pictures.some((p) => p.role === 'look_frame' || p.lookdev),
      hasPictures: pictures.length > 0,
      hasCast: !!char || coStars.length > 0,
      hasAudio: audios.length > 0 || !!form.voiceLine,
      hasRefmods: refmods.length > 0,
      hasKeyframes: !!form.keyframes
    },
    pictures,
    videos,
    audios,
    cast: { lead: char?.name || null, placeholder: char ? '{char}' : null, with: coStars, way: char ? (char.lora ? 'lora' : char.refmod ? 'refmod' : char.picture ? 'pictures' : 'words') : 'none' },
    loras,
    triggerLedger: buildTriggerLedger(loras),
    refmods: refmods.map((r) => ({ ...r, retention })),
    subjects,
    keyframes: form.keyframes || null,
    craft: {
      seconds: Number(form.seconds) || 5,
      aspect: form.aspect || '16:9',
      camera: form.camera || null,
      cinema: (form.cinema || []).map((c) => ({ id: c.id, label: c.label, snippet: c.snippet })),
      motionStyle: form.motion_style || 'live_action',
      beats: form.beats || [],
      intent: form.intent || null,
      locks: form.locks || null,
      voiceLine: form.voiceLine || null,
      overlapFrames: form.overlapFrames ?? 22,
      enhanceStrength: form.enhanceStrength === 'light' ? 'light' : 'full',
      enhance: !!form.enhance
    },
    lookDna: lookDna || form.lookDna || null,
    warnings
  }
}

function guessPictureRole(p) {
  const hint = `${p.roleHint || ''} ${p.file || ''}`.toLowerCase()
  if (/look development|look_frame|lookdev/.test(hint)) return 'look_frame'
  if (/previz_frame|blockout|blender/.test(hint)) return 'previz_frame'
  if (/wardrobe|outfit|costume|dress|coat|cloth/.test(hint)) return 'wardrobe'
  if (/prop|object|product|ticket/.test(hint)) return 'prop'
  if (/light|palette|mood/.test(hint)) return 'light_palette'
  if (/style/.test(hint)) return 'style'
  if (/environment|location|place|room|street|landscape/.test(hint)) return 'environment'
  return 'face'
}

function guessRefmodRole(r) {
  const hint = `${r.name} ${r.note}`.toLowerCase()
  if (/voice|audio/.test(hint)) return 'voice'
  if (/place|room|kitchen|street|location|env/.test(hint)) return 'place'
  if (/style|look/.test(hint)) return 'style'
  if (/prop|object/.test(hint)) return 'prop'
  return 'character'
}

export function briefPromptContext(brief) {
  if (!brief) return ''
  const lines = [`Shot brief (${brief.engine}${brief.variant === 'pika' ? ' · Pika H3 Flex' : ''}, ${brief.mode} mode, ${brief.craft.seconds}s, ${brief.craft.aspect}):`]
  const visualRefs = [...brief.pictures, ...brief.videos, ...brief.audios]
  if (visualRefs.length) {
    lines.push('Attached media, numbered per kind in attach order (use ONLY these labels):')
    for (const m of visualRefs) lines.push(`- ${m.tag}: ${m.roleHint || m.resolvedRole || m.role || m.kind}${m.previs ? ' — camera path, speed, framing and blocking ONLY; never its grey look, mannequins or lighting' : ''}`)
  } else if (brief.mode === 'reference') {
    lines.push('No picture, video or audio files are attached. Do NOT write <Picture N>, <Video N> or <Audio N> tags.')
  } else if (brief.mode === 'text') {
    lines.push('Text-to-video shot with no attached media: do NOT write <Picture N>, <Video N> or <Audio N> tags.')
  }
  if (brief.refmods.length) {
    lines.push(`RefMods (retention ${brief.refmods[0].retention}; referenced as <RefMod N>):`)
    for (const r of brief.refmods) lines.push(`- ${r.tag}: ${r.role} — ${r.note || r.name} (strength ${r.strength})`)
  }
  if (brief.subjects.length) {
    lines.push('Subject ownership (one identity owner per person; never give a person-picture\'s backdrop to the scene unless asked):')
    for (const s of brief.subjects) {
      lines.push(`- ${s.tag} ${s.name}: identity from ${s.identityFrom || 'the description'}${s.traitsFrom.length ? `; also takes ${s.traitsFrom.join('; ')}` : ''}${s.excluded.length ? `; exclude ${s.excluded.join('; ')}` : ''}`)
    }
  }
  if (brief.loras.length) {
    lines.push('Active LoRA stack (in load order — describe around each LoRA\'s job, never against it):')
    for (const l of brief.loras) {
      const trig = l.viaChar ? `identity comes from {char} (write {char}, never "${l.triggers[0] || 'its trigger'}" and never describe its face)` : l.triggers.length ? `required trigger: "${l.triggers.join('", "')}"${l.placement === 'start' ? ' (place at the start of [Shot 1])' : ''}` : 'no trigger word'
      lines.push(`- ${l.name} [${l.source}, ${l.category}] at ${l.strength} — ${trig}`)
    }
  }
  if (brief.craft.cinema.length) lines.push(`Cinematography setups already chosen (keep their wording intact): ${brief.craft.cinema.map((c) => c.snippet).join(' ')}`)
  if (brief.lookDna) {
    const d = brief.lookDna
    lines.push(`Approved Look DNA: ${[d.summary, d.lighting, d.materials, d.palette?.length ? `palette ${d.palette.join(', ')}` : ''].filter(Boolean).join(' · ')}`)
  } else if (brief.film.lookNotes || brief.film.lookbook) {
    const lb = brief.film.lookbook
    lines.push(`Film look: ${[brief.film.lookNotes, lb && Object.values(lb).filter(Boolean).join(' ')].filter(Boolean).join(' · ')}`)
  }
  lines.push('Precedence: a guiding/previz <Video N> owns camera path and blocking; structured Camera + Cinema + Camera LoRAs own camera when no video is attached. LookDev/style <Picture N> + Style LoRA + lookbook own materials, light and palette. Character LoRA/RefMod owns identity and voice; never re-describe {char}\'s face, hair, age or voice. Motion style + beats own body mechanics. Written <d> lines and <Audio N> own speech and sound.')
  return lines.join('\n')
}

const TAG_RE = /\{char\}|<(?:Picture|Video|Audio|Subject|RefMod) \d+>/g

export function validateEnhancedPrompt({ before = '', after = '', brief = null } = {}) {
  const text = String(after || '').trim()
  const issues = []
  const missing = []
  if (!text) return { ok: false, missing: ['empty prompt'], issues: ['The writer returned an empty prompt.'] }
  const beforeLines = [...String(before).matchAll(/<d>([\s\S]*?)<\/d>/g)].map((m) => m[1].trim())
  for (const line of beforeLines) {
    if (!text.includes(line)) missing.push(`<d>${line}</d>`)
  }
  for (const tag of String(before).match(TAG_RE) || []) {
    if (!text.includes(tag) && !missing.includes(tag)) missing.push(tag)
  }
  const warnings = []
  if (brief) {
    for (const rule of brief.triggerLedger?.rules || []) {
      const present = rule.phrase && (text.toLowerCase().includes(rule.phrase.toLowerCase()) || (rule.viaChar && text.includes('{char}')))
      if (!present) missing.push(`trigger "${rule.phrase}" (${rule.name})`)
    }
    const counts = { Picture: brief.pictures.length, Video: brief.videos.length, Audio: brief.audios.length, RefMod: brief.refmods.length }
    for (const m of text.matchAll(/<(Picture|Video|Audio|RefMod) (\d+)>/g)) {
      const kind = m[1]
      const k = Number(m[2])
      if (counts[kind] === 0) issues.push(`The rewrite names <${kind} ${k}>, but this shot has no ${kind.toLowerCase()} attached.`)
      else if (k > counts[kind]) issues.push(`The rewrite names <${kind} ${k}>, but only ${counts[kind]} ${kind.toLowerCase()} ${counts[kind] === 1 ? 'is' : 'are'} attached.`)
    }
    if (brief.mode === 'reference' && brief.pictures.length + brief.videos.length > 0) {
      for (const p of brief.pictures) if (!text.includes(p.tag)) warnings.push(`${p.tag} is attached but the rewrite never names it.`)
      for (const r of brief.refmods) if (!text.includes(r.tag)) warnings.push(`${r.tag} is attached but the rewrite never names it.`)
    }
  }
  if (missing.length) issues.push(`The rewrite dropped: ${missing.join(', ')}.`)
  return { ok: issues.length === 0, missing, issues, warnings }
}

export function preflightLoraStack({ extraLoras = [], brief = null, recommended = [] } = {}) {
  const issues = []
  const stack = brief?.loras || collectLoraStack({ extraLoras, recommended })
  if (stack.length > 4) issues.push({ level: 'warn', code: 'lora-stack-total', text: `${stack.length} LoRAs active in total (including character, bible and adapter LoRAs): past four they fight each other more than they add.` })
  for (const l of stack) {
    if (l.use === 'turnaround') issues.push({ level: 'warn', code: 'lora-turnaround', text: `${baseName(l.name)} is a character-sheet (turnaround) LoRA: it breaks motion in a normal video shot.` })
    if (l.worksInModes && brief?.mode && !l.worksInModes.includes(brief.mode)) {
      issues.push({ level: 'warn', code: 'lora-mode', text: `${baseName(l.name)} is tested for ${l.worksInModes.join(' / ')} mode, not ${brief.mode} mode.` })
    }
    if (l.category === 'camera' && /fpv/.test(normName(l.name)) && brief?.craft?.camera?.movement === 'static') {
      issues.push({ level: 'warn', code: 'lora-camera-clash', text: `${baseName(l.name)} adds head-mounted FPV motion, which fights the static camera pick.` })
    }
    if (l.recommendedStrength && l.category === 'physics' && l.strength > 0.5) {
      issues.push({ level: 'warn', code: 'lora-strength', text: `${baseName(l.name)} works best at ${l.recommendedStrength.value} (0.3–0.5); ${l.strength} can overpower the motion.` })
    }
  }
  const styles = stack.filter((l) => l.category === 'style' && l.source === 'shot')
  if (styles.length > 1) issues.push({ level: 'warn', code: 'lora-style-clash', text: `Two style LoRAs (${styles.map((s) => baseName(s.name)).join(', ')}) compete for the same look — keep the one that matches your lookbook.` })
  return issues
}
