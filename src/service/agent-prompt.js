import { craftPromptSection } from './director-craft.js'

export const LANGUAGE_CHOICES = ['English', 'Hindi', 'Bengali', 'Tamil', 'Telugu', 'Marathi', 'Spanish', 'French', 'German', 'Italian', 'Portuguese', 'Japanese', 'Korean', 'Chinese', 'Arabic']

export function agentPromptFor(film, settings) {
  const totalSeconds = Math.max(1, Math.round(Number(settings.targetSeconds) || film.targetSeconds || 120))
  const productionLanguage = settings.productionLanguage || film.productionLanguage || 'English'
  const dialogueLanguage = settings.dialogueLanguage || settings.language || film.language || 'English'
  const languages = [...new Set([dialogueLanguage, ...(settings.additionalLanguages || [])].filter(Boolean))]
  const lines = [
    'Create a complete Techlit Studio preproduction package using AGENT_INSTRUCTIONS.md and preproduction.schema.json.',
    '',
    `PROJECT TYPE: ${settings.projectType.toUpperCase()}`,
    `TITLE: ${film.name}`,
    `IDEA: ${film.logline || film.preproduction?.original?.film?.idea || 'Develop a compelling visual story from the supplied brief.'}`,
    `TOTAL TARGET RUNTIME: ${totalSeconds} seconds (${(totalSeconds / 60).toFixed(2)} minutes)`,
    `PRODUCTION TEXT LANGUAGE: ${productionLanguage}`,
    `DIALOGUE LANGUAGE: ${dialogueLanguage}`,
    `ALL DIALOGUE LANGUAGES: ${languages.join(', ')}`,
    `FRAME: ${film.aspect}`,
    `VISUAL DIRECTION: ${film.look?.notes || 'Cinematic, naturalistic and visually consistent.'}`
  ]
  if (settings.projectType === 'series') lines.push(`EPISODES: ${settings.episodeCount}${settings.episodeSeconds ? ` · average ${settings.episodeSeconds} seconds each` : ''}`, 'Use acts as episodes, with episode numbers, titles and seconds. targetSeconds is the whole series, not one episode.')
  if (settings.projectType === 'song') lines.push('Treat this as a music video: preserve exact lyrics, mark sung delivery, and shape scenes and beats around intro, verses, choruses, bridge and outro, with musical timing and sound direction.')
  const craft = settings.craft || film.craft
  const craftLines = craftPromptSection(craft)
  lines.push(
    `Write every non-dialogue field and document in ${productionLanguage}: title, logline, screenplay action and headings, delivery notes, documentation, character and location descriptions, props, shot actions, staging, camera notes, intents, beats, storyboard prompts, H3 prompt descriptions and sound direction. Never translate this production text into a dialogue language.`,
    `Write only spoken dialogue and sung lyrics in ${languages.join(', ')}. Preserve code-switching and exact multilingual wording; do not translate dialogue into ${productionLanguage}. Set language on dialogue elements, shots and beats, and use the matching H3 <d>[Language] tag. All labels, instructions and descriptions surrounding the spoken words remain in ${productionLanguage}.`,
    ...craftLines,
    '',
    'Include title, logline, cast, character bibles, locations, props, complete screenplay, detailed shots, shot contracts, exact dialogue, timed beats, storyboard-image prompts and complete H3 prompts. Keep all timing consistent with the target runtime.',
    'Return preproduction.json, screenplay.md, production-notes.md and optional relative assets. Validate the JSON against the schema before delivery. Do not render video or call paid services.'
  )
  if (craftLines.length) lines.push('Record the chosen craft on film.craft: preset, directors and structure.')
  return lines.join('\n')
}
