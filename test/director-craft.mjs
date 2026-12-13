// The director's-craft library: preset grammars, the Hollywood and Bollywood director shelves, story
// structures, and the way the choices reach the external-agent prompt and the preproduction package.
//   node test/director-craft.mjs
import assert from 'node:assert/strict'
import { CRAFT_STRUCTURES, DIRECTOR_PRESETS, MAX_STUDY_DIRECTORS, craftPromptSection, directorsOf } from '../src/service/director-craft.js'
import { agentPromptFor } from '../src/service/agent-prompt.js'
import { EXAMPLE_PREPRODUCTION, validatePreproduction } from '../src/service/preproduction.js'

let failed = 0
const check = (cond, msg) => {
  console.log(`${cond ? 'ok ' : 'FAIL'} ${msg}`)
  if (!cond) failed++
}

check(Object.keys(DIRECTOR_PRESETS).join(',') === 'hollywood,bollywood', 'the two presets are Hollywood and Bollywood')
const seen = new Set()
for (const [presetId, preset] of Object.entries(DIRECTOR_PRESETS)) {
  const cards = Object.entries(preset.directors)
  check(cards.length === 8, `${preset.label} has 8 directors`)
  check(preset.grammar.length >= 4, `${preset.label} preset grammar is written`)
  for (const [id, card] of cards) {
    check(!seen.has(id), `director id "${id}" is unique across presets`)
    seen.add(id)
    check(Boolean(card.name && card.blurb), `${presetId}/${id} has a name and blurb`)
    for (const field of ['structure', 'visual', 'dialogue', 'sound', 'emotion']) check(Boolean(card.craft?.[field]), `${presetId}/${id} craft.${field} is written`)
  }
  check(directorsOf(presetId).every((card) => card.id && card.name), `directorsOf("${presetId}") returns id+name cards`)
}
check(directorsOf('narnia').length === 0 && directorsOf().length === 0, 'unknown or missing preset: no directors')
check(Object.keys(CRAFT_STRUCTURES).length >= 4 && Object.values(CRAFT_STRUCTURES).every((s) => s.label && s.beats), 'four story structures with labels and beats')

check(craftPromptSection({}).length === 0 && craftPromptSection(null).length === 0 && craftPromptSection({ preset: '', directors: [], structure: '' }).length === 0, 'no choices: no craft section')
const bollywood = craftPromptSection({ preset: 'bollywood', directors: ['ss-rajamouli', 'satyajit-ray'], structure: 'bollywood-masala' })
const bollywoodText = bollywood.join('\n')
check(bollywoodText.includes("DIRECTOR'S CRAFT") && bollywoodText.includes('THE SPINE'), 'the section header and the spine lockstep are present')
check(bollywoodText.includes('rasa') && bollywoodText.includes('interval-block'), 'the Bollywood grammar (rasa, interval block) is quoted')
check(bollywoodText.includes('S.S. Rajamouli') && bollywoodText.includes('Satyajit Ray'), 'both chosen directors are quoted')
check(bollywoodText.includes('interval-block twist'), 'the masala structure beats are quoted')
const hollywood = craftPromptSection({ preset: 'hollywood', directors: ['christopher-nolan', 'bong-joon-ho', 'wong-kar-wai'] })
check(hollywood.join('\n').includes('Christopher Nolan') && !hollywood.join('\n').includes('Wong Kar-wai'), 'at most two directors are quoted')
check(craftPromptSection({ directors: ['ss-rajamouli'] }).length === 0, 'directors without a preset: still no section (directors live inside a preset)')

const film = { name: 'Test', logline: 'A test.', aspect: '16:9', targetSeconds: 120, scenes: [] }
const base = agentPromptFor(film, { projectType: 'film' })
check(!base.includes("DIRECTOR'S CRAFT"), 'without craft choices the prompt is unchanged')
const withCraft = agentPromptFor(film, { projectType: 'film', craft: { preset: 'bollywood', directors: ['mani-ratnam'], structure: 'save-the-cat' } })
check(withCraft.includes("DIRECTOR'S CRAFT") && withCraft.includes('Mani Ratnam') && withCraft.includes('Save the Cat'), 'craft choices are quoted into the agent prompt')
check(withCraft.includes('film.craft'), 'the agent is told to record the choices on film.craft')
check(!agentPromptFor({ ...film, craft: { preset: 'bollywood' } }, { projectType: 'film', craft: {} }).includes("DIRECTOR'S CRAFT"), 'explicit empty settings win over a film.craft from a previous package')

const pkg = structuredClone(EXAMPLE_PREPRODUCTION)
pkg.film.craft = { preset: 'bollywood', directors: ['satyajit-ray', 'guru-dutt'], structure: 'save-the-cat' }
check(validatePreproduction(pkg).valid, 'a package with film.craft validates')
const bad = structuredClone(EXAMPLE_PREPRODUCTION)
bad.film.craft = { preset: 'mollywood' }
check(!validatePreproduction(bad).valid, 'an unknown preset is rejected by the schema')

if (failed) {
  console.log(`${failed} failed`)
  process.exit(1)
}
