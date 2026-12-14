// Create's "Rewrite prompt from previs": the shot's prompt writer (Settings → Prompt writer — local Ollama or
// Hermes, Claude, Codex, or an OpenAI-compatible server) rewrites the shot's prompt so the video follows an
// uploaded previsualization clip: its camera path, speed and framing, and where the people stand and walk —
// never its look. The clip is named by its real <Video N> position among the shot's video references, and when
// frames are supplied the writer looks at them. The result is a proposal the person accepts or dismisses in
// Create; the original prompt is never overwritten silently. Same round-trip shape as promptenhance.js.
import { isHarness, harnessJson } from './harness.js'
import { briefPromptContext, mediaLabels } from './lookbrief.js'
import { ollamaJson } from './prompter.js'

const SCHEMA = { type: 'object', properties: { prompt: { type: 'string' } }, required: ['prompt'] }

const rulesFor = (tag) => `You rewrite a shot prompt for an AI video generator. A previsualization clip is attached to the shot as video reference ${tag}: a rough animatic that shows the intended camera move and the actors' blocking (where the people stand and walk), not the final look.

Rewrite the prompt so that:
- the camera path, speed and framing of the whole shot follow ${tag} exactly;
- the people stand, walk and settle where ${tag} shows them;
- the story, the action, the cast, the place, the timing and the look stay exactly as the prompt and the shot brief say.

Rules you must never break:
- Keep every name, every {char} placeholder and every <Picture n>, <Video n>, <Audio n>, <Subject n> and <RefMod n> reference exactly as written (${tag} is the previs). Keep every LoRA trigger word in place.
- Keep spoken lines (<d>...</d>) word for word, in place.
- Say clearly, once, that the shot follows ${tag} for its camera and blocking only, never its look — woven into the description, not as a note.
- Never mention mannequins, grey boxes, clay or the previs's lighting as something to show.
- Never add cuts or new shots, new characters, new spoken lines, or events that change what happens.
- Weave the additions into the same voice and tense — no lists, no headings, no commentary.
Answer as JSON: {"prompt": "the full rewritten prompt"}.`

// input: { prompt, seconds, mode, previs (a file path), media?, brief?, images? }.
// writer: writerOf(settings). call: a test's stand-in for the writer round-trip.
export async function rewritePrevisPrompt(input, { writer, gpuBusy = null, call = null } = {}) {
  const prompt = String(input?.prompt || '').trim()
  if (!prompt) throw new Error('Write the shot’s prompt first — there is nothing to rewrite yet.')
  if (!writer) throw new Error('Pick a prompt writer in Settings → Prompt writer first.')
  const labelled = mediaLabels(input.media || (input.previs ? [{ kind: 'video', file: input.previs, previs: true }] : []), input.mode || 'reference')
  const previsTag = input.previsTag || labelled.find((m) => m.kind === 'video' && m.previs)?.tag || 'the previs video'
  const RULES = rulesFor(previsTag)
  const context = [
    input.seconds ? `The shot is ${input.seconds} seconds long.` : null,
    input.mode && input.mode !== 'text' ? `It is a ${input.mode} shot (it starts from or matches the given media).` : null,
    input.brief ? briefPromptContext(input.brief) : null,
    input.images?.length ? `Frames from ${previsTag}, in time order:\n${input.images.map((im, i) => `${im.name || `previs-${i + 1}.jpg`}: ${im.label}`).join('\n')}${writer.engine === 'claude' ? '\nOpen each frame with the Read tool before you write.' : ''}` : null
  ].filter(Boolean)
  const user = `${context.length ? `${context.join('\n\n')}\n\n` : ''}The prompt:\n${prompt}`
  const ask =
    call ||
    (async () => {
      const engine = isHarness(writer.engine) ? writer.engine : 'local'
      const images = (input.images || []).map((im, i) => ({ name: im.name || `previs-${i + 1}.jpg`, data: im.data }))
      const out =
        engine === 'local'
          ? await ollamaJson({ system: RULES, user, schema: SCHEMA, model: writer.model || undefined, cpu: gpuBusy ? await gpuBusy().catch(() => false) : false, images: images.map((im) => im.data) })
          : await harnessJson({ engine, model: writer.model, system: RULES, user, schema: SCHEMA, images })
      return out?.prompt
    })
  const rewritten = String((await ask({ system: RULES, user, schema: SCHEMA })) || '').trim()
  if (!rewritten) throw new Error('The writer gave nothing back. Try again.')
  return rewritten
}
