// The prompt enhancer (Create's "Enhance — natural motion & cinematic" toggle): the person's prompt writer
// (Settings → Prompt writer — local Ollama, Claude, Codex, Hermes or an OpenAI-compatible server) rewrites the
// shot's prompt so the video model animates it like life, not like a mannequin. Its main job is the bodies:
// every person in frame gets directed movement — weight, inertia, follow-through, breathing, reactions — in the
// shot's own motion style (contract.js: live-action stays naturalistic, anime and stylized 3D may push further).
// Around that it adds natural motion in the surroundings and cinematic texture, while every asked-for thing
// stays put: the subject, the action, the camera, the spoken lines, the timing, the references.
// It runs at render time (studio.generatePreviews calls it when the shot's form has enhance on), so a queued
// night of saved shots enhances each one unattended; Create's Preview button calls the same pass over IPC.
// The original prompt is always kept on the job (plan.asked.prompt), and a writer that doesn't answer never
// blocks a render: the shot goes out as written, with a note.
import { cameraText } from './camera.js'
import { DEFAULT_MOTION_STYLE, MOTION_STYLES } from './contract.js'
import { isHarness, harnessJson } from './harness.js'
import { ollamaJson } from './prompter.js'

const SCHEMA = { type: 'object', properties: { prompt: { type: 'string' } }, required: ['prompt'] }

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
- Keep every name, every {char} placeholder and every <Picture n>, <Video n> and <Audio n> reference exactly as written.
- Keep spoken lines (<d>...</d>) word for word, in place.
- Never add cuts or new shots, new characters, new spoken lines, or events that change what happens.
- Never describe the main character's face or voice.
- Never move a body against the shot's movement style: live-action stays naturalistic (small gestures, restraint, nothing cartoonish); anime and stylized 3D may use anticipation, squash-and-stretch and pose-to-pose timing.
- Weave the additions into the description in the same voice and tense — no lists, no headings, no commentary.
Answer as JSON: {"prompt": "the full enhanced prompt"}.`

// strength 'light': the same rules, but the writer holds back — a touch, not a rewrite.
const LIGHT = `\nHold back: add at most one sentence of body movement and one of atmosphere, and stay very close to the original wording.`

// input: { prompt, seconds, mode, camera, character (a name), motionStyle, strength ('light'|'full') }.
// writer: writerOf(settings). call: a test's stand-in for the writer round-trip.
export async function enhancePrompt(input, { writer, gpuBusy = null, call = null } = {}) {
  const prompt = String(input?.prompt || '').trim()
  if (!prompt) throw new Error('Write the shot’s prompt first — there is nothing to enhance yet.')
  if (!writer) throw new Error('Pick a prompt writer in Settings → Prompt writer first.')
  const style = MOTION_STYLES[input?.motionStyle] ? input.motionStyle : DEFAULT_MOTION_STYLE
  const context = [
    input.seconds ? `The shot is ${input.seconds} seconds long.` : null,
    input.mode && input.mode !== 'text' ? `It is a ${input.mode} shot (it starts from or matches the given media).` : null,
    cameraText(input.camera) ? `The camera: ${cameraText(input.camera)}.` : null,
    input.character && input.character !== 'none' ? `The character in it is ${input.character} (written as {char}).` : null,
    `The movement style is ${MOTION_STYLES[style].label}: ${MOTION_STYLES[style].mode}`
  ].filter(Boolean)
  const system = input?.strength === 'light' ? RULES + LIGHT : RULES
  const user = `${context.length ? `${context.join(' ')}\n\n` : ''}The prompt:\n${prompt}`
  const ask =
    call ||
    (async () => {
      const engine = isHarness(writer.engine) ? writer.engine : 'local'
      const out =
        engine === 'local'
          ? await ollamaJson({ system, user, schema: SCHEMA, model: writer.model || undefined, cpu: gpuBusy ? await gpuBusy().catch(() => false) : false })
          : await harnessJson({ engine, model: writer.model, system, user, schema: SCHEMA })
      return out?.prompt
    })
  const enhanced = String((await ask({ system, user, schema: SCHEMA })) || '').trim()
  if (!enhanced) throw new Error('The writer gave nothing back. Try again.')
  return enhanced
}
