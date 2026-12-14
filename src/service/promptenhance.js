// The prompt enhancer (Create's "Enhance — natural motion & cinematic" toggle and "Enhance with Hermes" button):
// the person's prompt writer (Settings → Prompt writer — local Ollama, Claude, Codex, Hermes or an OpenAI-compatible
// server) rewrites the shot's prompt so the video model animates it like life, not like a mannequin. Its main job is
// the bodies: every person in frame gets directed movement — weight, inertia, follow-through, breathing, reactions —
// in the shot's own motion style (contract.js). Around that it adds natural motion in the surroundings and cinematic
// texture, while every asked-for thing stays put: the subject, the action, the camera, the spoken lines, the timing,
// the references, the LoRA trigger words and the RefMods.
// It adapts to what is actually attached (Shot Look Brief in lookbrief.js): a Text shot with no media, First/last
// frame, Continue, or any References mix (with or without LookDev frames, a guiding video or audio). When reference
// frames are attached to the call, the writer sees them too.
// It runs at render time (studio.generatePreviews calls it when the shot's form has enhance on), so a queued
// night of saved shots enhances each one unattended; Create's Preview / Enhance button calls the same pass over IPC.
// The original prompt is always kept on the job (plan.asked.prompt), and a writer that doesn't answer never
// blocks a render: the shot goes out as written, with a note.
import { cameraText } from './camera.js'
import { DEFAULT_MOTION_STYLE, MOTION_STYLES } from './contract.js'
import { isHarness, harnessJson } from './harness.js'
import { applyTriggerLedger, briefPromptContext, validateEnhancedPrompt } from './lookbrief.js'
import { ollamaJson } from './prompter.js'

const SCHEMA = {
  type: 'object',
  properties: {
    prompt: { type: 'string' },
    reply: { type: 'string' },
    refMap: { type: 'array', items: { type: 'object', properties: { tag: { type: 'string' }, job: { type: 'string' } }, required: ['tag', 'job'] } },
    loraNotes: { type: 'array', items: { type: 'object', properties: { name: { type: 'string' }, note: { type: 'string' } }, required: ['name', 'note'] } },
    warnings: { type: 'array', items: { type: 'string' } }
  },
  required: ['prompt']
}

const RULES = `You enhance a prompt for an AI video generator. Rewrite the person's prompt so the shot feels alive and filmed. Your main job is the bodies: direct how every person in frame moves, so the video model animates them like living people, never mannequins.

Body movement — always direct it, woven into the action:
- weight and balance: physical weight, firm foot contact, a settle after each move;
- inertia and follow-through: momentum carries a move on, hair and cloth lag and settle after the body;
- life at rest: breathing, blinks, small eye movements, small gestures and posture shifts — even a waiting person is alive;
- reactions with a beat of delay: a glance first, then the turn; a breath, then the answer;
- arcs and ease: moves travel arcs and ease in and out, never even, robotic spacing.

Then add, only what fits the place:
- natural motion in the surroundings: air moving hair, cloth and foliage, light shifting, dust, steam, reflections, small background life;
- cinematic texture: how the light and the lens behave, depth, atmosphere.

Rules you must never break:
- Keep everything the prompt asks for: the subject, the action and what happens, the place, the camera and its movement, the timing, the mood.
- Keep every name, every {char} placeholder and every <Picture n>, <Video n>, <Audio n>, <Subject n> and <RefMod n> reference exactly as written.
- Keep every LoRA trigger word listed in the brief exactly as written, in the position asked for. Never describe what a Style, Character, Camera or Motion LoRA already supplies, and never write prose that fights it.
- Keep spoken lines (<d>...</d>) word for word, in place.
- Never add cuts or new shots, new characters, new spoken lines, or events that change what happens.
- Never describe the main character's face, hair, age or voice.
- Never invent <Picture n>, <Video n>, <Audio n> or <RefMod n> labels that are not in the attached list. When no video or audio is attached, write no <Video n> or <Audio n> tags.
- Never move a body against the shot's movement style: live-action stays naturalistic (small gestures, restraint, nothing cartoonish); anime and stylized 3D may use anticipation, squash-and-stretch and pose-to-pose timing.
- Weave the additions into the description in the same voice and tense — no lists, no headings, no commentary inside "prompt".
Answer as JSON: {"prompt": "the full enhanced prompt", "reply": "one sentence on what you directed", "refMap": [{"tag": "<Picture 1>", "job": "what it supplies"}], "loraNotes": [{"name": "...", "note": "what this LoRA supplies"}], "warnings": ["any conflict the director should know about"]}.`

const MODE_GUIDE = {
  text: 'Mode: Text to video. There are no reference pictures, clips or sounds: keep the full section layout (integrated_multimodal_description with [Shot 1], overall_soundscape, non_diegetic_music) and write every visual and sound fact in positive physical words.',
  frames: 'Mode: First / last frame. The opening picture (and last picture, if two are attached) is fixed. Do not re-describe its look in static detail: direct what changes — the action, body mechanics, camera move, light shift, physics and sound — as one continuous shot that opens on the first frame and, when given, settles onto the last frame at the end.',
  continue: 'Mode: Continue a video. Open holding the source clip\'s final arrangement (same people, positions, framing and light) and direct only the new action, camera, physics and sound that follow.',
  reference: 'Mode: References (Ref2VA). Keep the six H3 sections (subject_definitions, summary, retention_analysis, detailed_description, overall_soundscape, non_diegetic_music) and their order. Every attached <Picture N>, <Video N> and <RefMod N> must have one clear job in subject_definitions and retention_analysis; in detailed_description refer to people and things as <Subject N>.'
}

const LIGHT = `\nHold back: add at most one sentence of body movement and one of atmosphere, and stay very close to the original wording.`

function contextOf(input) {
  const style = MOTION_STYLES[input?.motionStyle] ? input.motionStyle : DEFAULT_MOTION_STYLE
  return [
    input.seconds ? `The shot is ${input.seconds} seconds long.` : null,
    input.mode && input.mode !== 'text' ? `It is a ${input.mode} shot (it starts from or matches the given media).` : null,
    cameraText(input.camera) ? `The camera: ${cameraText(input.camera)}.` : null,
    input.character && input.character !== 'none' ? `The character in it is ${input.character}${input.character === '{char}' || input.hasCharPlaceholder ? ' (written as {char})' : ''}.` : null,
    `The movement style is ${MOTION_STYLES[style].label}: ${MOTION_STYLES[style].mode}`
  ].filter(Boolean)
}

// input: { prompt, seconds, mode, camera, character, motionStyle, strength ('light'|'full'), engine, variant,
//          brief (Shot Look Brief), images ([{ name, data, label }]), compiledCamera, compiledBeats, note }.
// Returns { prompt, reply, refMap, loraNotes, warnings, missing, visionWarning }.
export async function enhanceVideoPrompt(input, { writer, gpuBusy = null, call = null } = {}) {
  const prompt = String(input?.prompt || '').trim()
  if (!prompt) throw new Error('Write the shot’s prompt first — there is nothing to enhance yet.')
  if (!writer) throw new Error('Pick a prompt writer in Settings → Prompt writer first.')
  const brief = input.brief || null
  const strength = input.strength || brief?.craft?.enhanceStrength || 'full'
  const system = [
    RULES,
    MODE_GUIDE[input.mode || brief?.mode] || '',
    brief ? 'PRECEDENCE & ROLES\nWhen inputs disagree, a guiding/previz video owns camera path and blocking; the LookDev or style picture, Style LoRA and lookbook own materials, light and palette; the character LoRA or RefMod owns identity and voice; the motion style and timed beats own body mechanics; written <d> lines and audio own speech and sound. Never let a person-picture\'s background replace the shot\'s place unless the prompt asks for that place.' : '',
    strength === 'light' ? LIGHT : ''
  ].filter(Boolean).join('\n\n')
  const user = [
    ...contextOf(input),
    brief ? briefPromptContext(brief) : null,
    input.compiledCamera ? `Compiled camera sentence (keep it first in the shot description): ${input.compiledCamera}` : null,
    input.compiledBeats ? `Compiled timeline & contract block (agree with every beat, eyeline and motion principle; do not contradict or duplicate its labels):\n${input.compiledBeats}` : null,
    input.note ? `The director's note for this pass: ${input.note}` : null,
    input.images?.length ? `Reference frames are attached as images, in this order:\n${input.images.map((im, i) => `${im.name || `reference-${i + 1}.jpg`}: ${im.label}`).join('\n')}${writer.engine === 'claude' ? '\nOpen each image file in your working folder with the Read tool before you write.' : ''}` : null,
    `The prompt:\n${prompt}`
  ].filter(Boolean).join('\n\n')

  let meta = null
  const ask =
    call ||
    (async () => {
      const engine = isHarness(writer.engine) ? writer.engine : 'local'
      const images = (input.images || []).map((im, i) => ({ name: im.name || `reference-${i + 1}.jpg`, data: im.data }))
      const out =
        engine === 'local'
          ? await ollamaJson({ system, user, schema: SCHEMA, model: writer.model || undefined, cpu: gpuBusy ? await gpuBusy().catch(() => false) : false, images: images.map((im) => im.data) })
          : await harnessJson({ engine, model: writer.model, system, user, schema: SCHEMA, images, timeoutMs: input.timeoutMs || 300000, onMeta: (m) => (meta = m) })
      return out
    })
  const raw = await ask({ system, user, schema: SCHEMA, images: input.images || [] })
  const data = typeof raw === 'string' ? { prompt: raw } : raw || {}
  let enhanced = String(data.prompt || '').trim()
  if (!enhanced) throw new Error('The writer gave nothing back. Try again.')
  if (brief?.triggerLedger?.rules?.length) enhanced = applyTriggerLedger(enhanced, brief.triggerLedger).prompt
  const check = brief ? validateEnhancedPrompt({ before: prompt, after: enhanced, brief }) : { ok: true, missing: [], issues: [], warnings: [] }
  const warnings = [
    ...(Array.isArray(data.warnings) ? data.warnings.filter(Boolean).map(String) : []),
    ...(brief?.warnings || []),
    ...check.warnings,
    ...check.issues
  ]
  let visionWarning = null
  if (meta && input.images?.length && !meta.seesPictures) {
    visionWarning = `Hermes's selected model did not accept the ${input.images.length} reference image${input.images.length === 1 ? '' : 's'}, so it wrote from the brief and your words alone. Pick a vision-capable model in Hermes (hermes model) to have it look at the pictures.`
    warnings.push(visionWarning)
  }
  return {
    prompt: enhanced,
    reply: String(data.reply || '').trim(),
    refMap: Array.isArray(data.refMap) ? data.refMap : [],
    loraNotes: Array.isArray(data.loraNotes) ? data.loraNotes : [],
    warnings,
    missing: check.missing,
    valid: check.ok,
    issues: check.issues,
    visionWarning
  }
}

// Backwards-compatible string form (render-time callers and older tests).
export async function enhancePrompt(input, opts = {}) {
  return (await enhanceVideoPrompt(input, opts)).prompt
}
