// Create's "Rewrite prompt from previs" (Tushar's plan): the shot's prompt writer (Settings → Prompt writer —
// local Ollama or Hermes, Claude, Codex, or an OpenAI-compatible server) rewrites the shot's prompt so the
// video follows an uploaded previsualization clip: its camera path, speed and framing, and where the people
// stand and walk — never its look. The result is a proposal the person accepts or dismisses in Create; the
// original prompt is never overwritten silently. Same round-trip shape as promptenhance.js.
import { isHarness, harnessJson } from './harness.js'
import { ollamaJson } from './prompter.js'

const SCHEMA = { type: 'object', properties: { prompt: { type: 'string' } }, required: ['prompt'] }

const RULES = `You rewrite a shot prompt for an AI video generator. A previsualization clip is attached to the shot as its first video reference (<Video 1>): a rough animatic that shows the intended camera move and the actors' blocking (where the people stand and walk), not the final look.

Rewrite the prompt so that:
- the camera path, speed and framing of the whole shot follow <Video 1> exactly;
- the people stand, walk and settle where <Video 1> shows them;
- the story, the action, the cast, the place, the timing and the look stay exactly as the prompt says.

Rules you must never break:
- Keep every name, every {char} placeholder and every <Picture n>, <Video n> and <Audio n> reference exactly as written (<Video 1> is the previs).
- Keep spoken lines (<d>...</d>) word for word, in place.
- Say clearly, once, that the shot follows <Video 1> for its camera and blocking only, never its look — woven into the description, not as a note.
- Never add cuts or new shots, new characters, new spoken lines, or events that change what happens.
- Weave the additions into the same voice and tense — no lists, no headings, no commentary.
Answer as JSON: {"prompt": "the full rewritten prompt"}.`

// input: { prompt, seconds, mode, previs (a file path — it is the shot's first video reference) }.
// writer: writerOf(settings). call: a test's stand-in for the writer round-trip.
export async function rewritePrevisPrompt(input, { writer, gpuBusy = null, call = null } = {}) {
  const prompt = String(input?.prompt || '').trim()
  if (!prompt) throw new Error('Write the shot’s prompt first — there is nothing to rewrite yet.')
  if (!writer) throw new Error('Pick a prompt writer in Settings → Prompt writer first.')
  const context = [
    input.seconds ? `The shot is ${input.seconds} seconds long.` : null,
    input.mode && input.mode !== 'text' ? `It is a ${input.mode} shot (it starts from or matches the given media).` : null
  ].filter(Boolean)
  const user = `${context.length ? `${context.join(' ')}\n\n` : ''}The prompt:\n${prompt}`
  const ask =
    call ||
    (async () => {
      const engine = isHarness(writer.engine) ? writer.engine : 'local'
      const out =
        engine === 'local'
          ? await ollamaJson({ system: RULES, user, schema: SCHEMA, model: writer.model || undefined, cpu: gpuBusy ? await gpuBusy().catch(() => false) : false })
          : await harnessJson({ engine, model: writer.model, system: RULES, user, schema: SCHEMA })
      return out?.prompt
    })
  const rewritten = String((await ask({ system: RULES, user, schema: SCHEMA })) || '').trim()
  if (!rewritten) throw new Error('The writer gave nothing back. Try again.')
  return rewritten
}
