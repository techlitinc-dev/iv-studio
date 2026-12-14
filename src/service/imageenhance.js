// Create → Image's prompt enhancer: the prompt writer chosen in Settings (Hermes, Claude, ChatGPT, local Ollama
// or an OpenAI-compatible server) looks at the prompt, the attached pictures (when editing or referencing), the
// stacked image LoRAs and their trigger words, and the chosen model family's own habits, and proposes a clearer,
// more specific image prompt as a diff. It never changes the prompt silently and never drops a reference label
// or a LoRA trigger word.
import { isHarness, harnessJson } from './harness.js'
import { applyTriggerLedger, buildTriggerLedger, collectLoraStack } from './lookbrief.js'
import { ollamaJson } from './prompter.js'

const SCHEMA = {
  type: 'object',
  properties: {
    prompt: { type: 'string' },
    negative: { type: 'string' },
    reply: { type: 'string' },
    loraNotes: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, note: { type: 'string' } }, required: ['name', 'note'] } },
    warnings: { type: 'array', items: { type: 'string' } }
  },
  required: ['prompt']
}

const FAMILY_STYLE = {
  h3image: 'MiniMax H3 Image: in Edit mode <Picture 1> is the picture to change and <Picture 2> onward are references. Keep what the user asks to keep; name every picture label you use. There is no negative prompt — describe positively what should be there.',
  'runpod-h3': 'MiniMax H3 Image: in Edit mode <Picture 1> is the picture to change and <Picture 2> onward are references. Keep what the user asks to keep; name every picture label you use. There is no negative prompt — describe positively what should be there.',
  flux2: 'Flux.2 Klein: write one clear, concrete paragraph (subject, setting, light, lens/texture, mood). In Edit mode say precisely what changes and what stays the same. No negative prompt.',
  flux3: 'Flux 3 Klein: write one clear, concrete paragraph (subject, setting, light, lens/texture, mood). In Edit mode say precisely what changes and what stays the same. No negative prompt.',
  krea2: 'Krea 2: write a vivid, concrete photographic or illustrative description (subject, setting, light, texture, mood). In Edit mode say what changes and what stays.',
  qwen: 'Qwen Image: write a clear, specific description; put any exact lettering in quotes. In Edit mode say what changes and what stays.',
  zimage: 'Z-Image: write a concise, concrete visual description (subject, setting, light, style).',
  chatgpt: 'ChatGPT Images: write the way you would ask a designer in plain sentences (subject, place, light, style). Put exact words to render in quotes. In Edit mode call the pictures <Picture 1>, <Picture 2> in order and say what changes and what stays.',
  gptimage: 'GPT Image: plain, concrete sentences (subject, place, light, style). Put exact lettering in quotes. In Edit mode call the pictures <Picture 1>, <Picture 2> in order and say what changes and what stays.'
}

export function validateImagePrompt({ before = '', after = '', refCount = 0, ledger = null } = {}) {
  const text = String(after || '').trim()
  const missing = []
  const issues = []
  if (!text) return { ok: false, missing: ['empty prompt'], issues: ['The writer returned an empty prompt.'] }
  for (const tag of new Set(String(before).match(/<Picture \d+>/g) || [])) {
    if (!text.includes(tag)) missing.push(tag)
  }
  for (const m of text.matchAll(/<Picture (\d+)>/g)) {
    if (Number(m[1]) > refCount) issues.push(`The rewrite names <Picture ${m[1]}>, but ${refCount} picture${refCount === 1 ? ' is' : 's are'} attached.`)
  }
  for (const rule of ledger?.rules || []) {
    if (rule.phrase && !text.toLowerCase().includes(rule.phrase.toLowerCase())) missing.push(`trigger "${rule.phrase}" (${rule.name})`)
  }
  if (missing.length) issues.push(`The rewrite dropped: ${missing.join(', ')}.`)
  return { ok: issues.length === 0, missing, issues }
}

// input: { prompt, negative?, mode ('generate'|'edit'), family, familyLabel?, tips?, noNegative?, aspect?,
//          refs?: string[]|{file,roleHint}[], images?: [{name,data,label}], loras?: [{name,strength,triggers?}],
//          loraLibrary?, note? }
export async function enhanceImagePrompt(input, { writer, gpuBusy = null, call = null, harness = { isHarness, harnessJson } } = {}) {
  const prompt = String(input?.prompt || '').trim()
  if (!prompt) throw new Error('Write the picture’s prompt first — there is nothing to enhance yet.')
  if (!writer) throw new Error('Pick a prompt writer in Settings → Prompt writer first.')
  const mode = input.mode === 'edit' ? 'edit' : 'generate'
  const refs = (input.refs || []).map((r, i) => (typeof r === 'string' ? { file: r, tag: `<Picture ${i + 1}>` } : { ...r, tag: `<Picture ${i + 1}>` }))
  const stack = collectLoraStack({ extraLoras: input.loras || [], loraLibrary: input.loraLibrary || [] })
  const ledger = buildTriggerLedger(stack)
  const family = input.family || 'h3image'
  const familyRule = FAMILY_STYLE[family] || FAMILY_STYLE.h3image
  const system = `You enhance a prompt for an AI image model inside Techlit Studio. Make the prompt more specific, physical and photographable (or truer to the requested medium), while keeping every fact, reference label and LoRA trigger word the person wrote.

MODEL FAMILY
${familyRule}
${input.tips ? `Family tips: ${input.tips}` : ''}

RULES YOU MUST NEVER BREAK
- Keep the subject, action, place, light, palette, style and any exact quoted text the person asked for.
- Keep every <Picture N> label exactly as written; never invent a <Picture N> beyond the attached pictures.${mode === 'generate' && !refs.length ? ' No pictures are attached: write no <Picture N> tags.' : ''}
- Keep every LoRA trigger word listed below verbatim. Never describe what a Style or Character LoRA already supplies, and never contradict it.
- In Edit mode, say clearly what changes and what stays the same.
- No named real people, no named artists or franchises. No camera/render settings (steps, CFG, megapixels).
Answer as JSON: {"prompt": "the full enhanced prompt"${input.noNegative ? '' : ', "negative": "optional tidy negative prompt (only if the person already used one or one clearly helps)"'}, "reply": "one sentence on what you improved", "loraNotes": [{"name": "...", "note": "what this LoRA supplies"}], "warnings": ["any conflict to flag"]}.`

  const user = [
    `Mode: ${mode === 'edit' ? 'Edit attached picture(s)' : 'Generate a new picture'} · Model: ${input.familyLabel || family} · Shape: ${input.aspect || '1:1'}`,
    refs.length ? `Attached pictures in order:\n${refs.map((r, i) => `- <Picture ${i + 1}>: ${r.roleHint || (mode === 'edit' && i === 0 ? 'the picture to edit' : 'reference picture')} (${String(r.file).split(/[\\/]/).pop()})`).join('\n')}` : 'No pictures attached.',
    stack.length ? `Active LoRAs (keep their triggers, describe around their style):\n${stack.map((l) => `- ${l.name} at ${l.strength}${l.triggers.length ? ` — trigger: "${l.triggers.join('", "')}"` : ''}`).join('\n')}` : null,
    input.images?.length ? `Reference images attached for you to look at:\n${input.images.map((im, i) => `${im.name || `reference-${i + 1}.jpg`}: ${im.label}`).join('\n')}${writer.engine === 'claude' ? '\nOpen each image file in your working folder with the Read tool before you write.' : ''}` : null,
    input.note ? `The director's note: ${input.note}` : null,
    `The prompt:\n${prompt}`,
    !input.noNegative && String(input.negative || '').trim() ? `Current negative prompt:\n${String(input.negative).trim()}` : null
  ].filter(Boolean).join('\n\n')

  let meta = null
  const ask =
    call ||
    (async () => {
      const engine = harness.isHarness(writer.engine) ? writer.engine : 'local'
      const images = (input.images || []).map((im, i) => ({ name: im.name || `reference-${i + 1}.jpg`, data: im.data }))
      return engine === 'local'
        ? ollamaJson({ system, user, schema: SCHEMA, model: writer.model || undefined, cpu: gpuBusy ? await gpuBusy().catch(() => false) : false, images: images.map((im) => im.data) })
        : harness.harnessJson({ engine, model: writer.model, system, user, schema: SCHEMA, images, timeoutMs: input.timeoutMs || 300000, onMeta: (m) => (meta = m) })
    })
  const raw = await ask({ system, user, schema: SCHEMA, images: input.images || [] })
  const data = typeof raw === 'string' ? { prompt: raw } : raw || {}
  let enhanced = String(data.prompt || '').trim()
  if (!enhanced) throw new Error('The writer gave nothing back. Try again.')
  enhanced = applyTriggerLedger(enhanced, ledger).prompt
  const check = validateImagePrompt({ before: prompt, after: enhanced, refCount: refs.length, ledger })
  const warnings = [
    ...(Array.isArray(data.warnings) ? data.warnings.filter(Boolean).map(String) : []),
    ...check.issues
  ]
  let visionWarning = null
  if (meta && input.images?.length && !meta.seesPictures) {
    visionWarning = `Hermes's selected model did not accept the ${input.images.length} attached picture${input.images.length === 1 ? '' : 's'}, so it wrote from your words alone. Pick a vision-capable model in Hermes (hermes model) to have it look at the pictures.`
    warnings.push(visionWarning)
  }
  return {
    prompt: enhanced,
    negative: !input.noNegative && typeof data.negative === 'string' ? data.negative.trim() : undefined,
    reply: String(data.reply || '').trim(),
    loraNotes: Array.isArray(data.loraNotes) ? data.loraNotes : [],
    warnings,
    missing: check.missing,
    valid: check.ok,
    issues: check.issues,
    visionWarning
  }
}
