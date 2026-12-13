import { SHOT_SIZES } from './camera.js'

export const PREPRODUCTION_FORMAT = 'ivstudio.preproduction'
export const PREPRODUCTION_VERSION = 1

const string = { type: 'string' }
const id = { type: 'string', minLength: 1, maxLength: 100 }
const asset = {
  type: 'object',
  properties: {
    id: id,
    kind: { type: 'string', enum: ['image', 'audio'] },
    path: string,
    sha256: { type: 'string', pattern: '^[a-fA-F0-9]{64}$' },
    duration: { type: 'number', minimum: 0 },
    label: string
  },
  required: ['id', 'kind', 'path']
}
const intent = {
  type: 'object',
  properties: {
    purpose: { type: 'string', maxLength: 300 },
    objective: { type: 'string', maxLength: 300 },
    obstacle: { type: 'string', maxLength: 300 },
    reveals: { type: 'string', maxLength: 300 },
    turn: { type: 'string', maxLength: 300 },
    emotion: { type: 'object', properties: { start: { type: 'string', maxLength: 120 }, end: { type: 'string', maxLength: 120 } } },
    relation: { type: 'object', properties: { prev: { type: 'string', maxLength: 200 }, next: { type: 'string', maxLength: 200 } } },
    role: { type: 'string', enum: ['coverage', 'transition', 'reaction', 'pause'] }
  }
}
const beat = {
  type: 'object',
  properties: {
    id,
    from: { type: 'number', minimum: 0 },
    to: { type: 'number', exclusiveMinimum: 0 },
    camera: { type: ['string', 'object'] },
    action: string,
    dialogue: string,
    expression: string,
    eyeline: string,
    lighting: string,
    sound: string,
    framing: { type: 'string', enum: Object.keys(SHOT_SIZES), description: `Optional shot framing size: ${Object.keys(SHOT_SIZES).join(', ')}. Put descriptive camera notes in camera.` },
    language: string,
    motion_principles: { type: 'array', items: string, maxItems: 4 },
    secondary_motion: { type: 'object' },
    storyboardPrompt: string,
    image: { anyOf: [id, { type: 'null' }] },
    approved: { type: 'boolean' }
  },
  required: ['from', 'to', 'action']
}
const shot = {
  type: 'object',
  properties: {
    id,
    action: string,
    staging: string,
    camera: string,
    ends: string,
    characters: { type: 'array', items: id },
    speaker: string,
    line: string,
    seconds: { type: 'number', minimum: 1, maximum: 15 },
    seed: { anyOf: [{ type: 'integer', minimum: 0 }, { type: 'null' }] },
    character: string,
    prompt: string,
    promptFor: { type: 'string', enum: ['h3'] },
    language: string,
    intent,
    locks: {
      type: 'object',
      properties: {
        character_identity: { type: 'boolean' },
        wardrobe: { type: 'boolean' },
        location: { type: 'boolean' },
        look: { type: 'boolean' },
        loras: { type: 'boolean' }
      }
    },
    motion_style: { type: 'string', enum: ['live_action', 'anime', 'stylized_3d'] },
    stage: { type: 'object' },
    continues: { type: 'boolean' },
    animatorNotes: string,
    sketch: { anyOf: [id, { type: 'null' }] },
    voice: { anyOf: [id, { type: 'null' }] },
    beats: { type: 'array', maxItems: 5, items: beat }
  },
  required: ['id', 'action', 'camera', 'characters', 'speaker', 'line', 'seconds', 'prompt', 'beats']
}
const scene = {
  type: 'object',
  properties: {
    id,
    actId: id,
    heading: string,
    location: string,
    locationId: string,
    time: string,
    inside: { type: 'boolean' },
    animatorNotes: string,
    elements: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          type: { type: 'string', enum: ['action', 'dialogue'] },
          text: string,
          who: string,
          delivery: string,
          language: string
        },
        required: ['type', 'text']
      }
    },
    shots: { type: 'array', items: shot }
  },
  required: ['id', 'heading', 'elements', 'shots']
}

export const PREPRODUCTION_JSON_SCHEMA = {
  $schema: 'https://json-schema.org/draft/2020-12/schema',
  $id: 'https://techlit.studio/schemas/ivstudio-preproduction-1.json',
  title: 'Techlit Studio preproduction package',
  type: 'object',
  required: ['format', 'version', 'film', 'scenes'],
  properties: {
    format: { const: PREPRODUCTION_FORMAT },
    version: { const: PREPRODUCTION_VERSION },
    source: {
      type: 'object',
      properties: {
        id: string,
        createdAt: string,
        generator: { type: 'object', properties: { name: string, version: string } }
      }
    },
    film: {
      type: 'object',
      required: ['name', 'logline', 'aspect', 'targetSeconds'],
      properties: {
        name: string,
        logline: string,
        idea: string,
        audience: string,
        genre: string,
        tone: string,
        aspect: { type: 'string', enum: ['16:9', '9:16', '1:1', '4:3', '3:4', '3:2', '2:3', '21:9'] },
        kind: { type: 'string', enum: ['film', 'song', 'series'] },
        targetSeconds: { type: 'number', exclusiveMinimum: 0, description: 'Total target runtime in seconds; for a series, all episodes combined.' },
        episodeCount: { type: 'integer', minimum: 1 },
        episodeSeconds: { anyOf: [{ type: 'number', exclusiveMinimum: 0 }, { type: 'null' }], description: 'Optional average seconds per episode for a series.' },
        language: { type: 'string', description: 'Primary spoken-dialogue language.' },
        productionLanguage: { type: 'string', description: 'Language for all production text and documentation; spoken dialogue uses language and languages.' },
        languages: { type: 'array', items: string, uniqueItems: true, description: 'All spoken-dialogue languages, including the primary dialogue language.' },
        look: { type: 'object' },
        craft: { type: 'object', properties: { preset: { type: 'string', enum: ['hollywood', 'bollywood'] }, directors: { type: 'array', items: string, maxItems: 2 }, structure: { type: 'string' } }, description: "The director's-craft choices from the generation brief: storytelling preset, up to two directors studied, and the story structure." },
        settings: { type: 'object', properties: { video: { const: 'h3' }, picture: string, speed: { anyOf: [string, { type: 'null' }] } } }
      }
    },
    acts: { type: 'array', items: { type: 'object', properties: { id, title: string, minutes: { type: 'number', exclusiveMinimum: 0 }, episode: { type: 'integer', minimum: 1 }, seconds: { type: 'number', exclusiveMinimum: 0 } }, required: ['id', 'title'] } },
    cast: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id,
          characterId: { anyOf: [string, { type: 'null' }] },
          as: string,
          description: string,
          outfit: string,
          voiceNote: string,
          face: { anyOf: [id, { type: 'null' }] }
        },
        required: ['id', 'as']
      }
    },
    locations: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          id,
          name: string,
          description: string,
          prompt: string,
          pictures: { type: 'array', items: id },
          angles: { type: 'array', items: { type: 'object' } }
        },
        required: ['id', 'name']
      }
    },
    props: {
      type: 'array',
      items: { type: 'object', properties: { id, name: string, description: string, pictures: { type: 'array', items: id } }, required: ['id', 'name'] }
    },
    assets: { type: 'array', items: asset },
    scenes: { type: 'array', items: scene },
    screenplay: string,
    documentation: { type: 'object' },
    extensions: { type: 'object' }
  }
}

export const EXAMPLE_PREPRODUCTION = {
  format: PREPRODUCTION_FORMAT,
  version: PREPRODUCTION_VERSION,
  source: { id: 'example-one-more-try', createdAt: '2026-01-01T00:00:00.000Z', generator: { name: 'Techlit Studio example', version: '1' } },
  film: {
    name: 'One More Try',
    logline: 'A potter finally recognises the bowl she has been trying to make.',
    idea: 'A potter who can never stop at one more bowl has a quiet moment of satisfaction.',
    audience: 'Short-film audience',
    genre: 'Quiet drama',
    tone: 'Warm and restrained',
    aspect: '16:9',
    kind: 'film',
    targetSeconds: 10,
    episodeCount: 1,
    episodeSeconds: null,
    productionLanguage: 'English',
    language: 'English',
    languages: ['English'],
    look: { notes: 'Natural rainy-night light, realistic colours, soft film grain, gentle contrast', loras: [] },
    settings: { video: 'h3', picture: 'auto', speed: null }
  },
  acts: [{ id: 'act-1', title: 'Act 1', minutes: 1 }],
  cast: [{ id: 'cast-tess', characterId: 'tess', as: 'Tess', description: '', outfit: 'Clay-dusted navy work apron over a cream linen shirt', voiceNote: 'Quiet, warm and satisfied', face: null }],
  locations: [{ id: 'location-studio', name: 'Pottery studio', description: 'A small orderly pottery studio at night, rain on the skylight, warm task lamps and shelves of unfinished bowls', prompt: '', pictures: [] }],
  props: [{ id: 'prop-bowl', name: 'Finished bowl', description: 'A small balanced terracotta bowl with a softly rounded rim', pictures: [] }],
  assets: [],
  scenes: [{
    id: 'scene-1',
    actId: 'act-1',
    heading: 'INT. POTTERY STUDIO - NIGHT',
    location: 'Pottery studio',
    locationId: 'location-studio',
    time: 'NIGHT',
    inside: true,
    animatorNotes: 'Keep the bowl in both hands and preserve the quiet, unhurried pace.',
    elements: [
      { type: 'action', text: 'Rain taps the skylight. Tess lifts a finished bowl off the wheel and turns it in the light.' },
      { type: 'dialogue', who: 'Tess', text: "That's the one.", delivery: 'to herself' }
    ],
    shots: [
      {
        id: 'shot-1',
        action: 'Tess lifts the finished bowl off the wheel and turns it carefully in the lamplight.',
        staging: 'Tess is seated at the pottery wheel screen-left, holding the bowl with both hands at chest height.',
        camera: 'Wide shot, slow push in',
        ends: 'The wheel has stopped. Tess holds the bowl still and looks down at it.',
        characters: ['cast-tess'],
        speaker: '',
        line: '',
        seconds: 5,
        seed: 4242,
        character: 'cast-tess',
        prompt: 'integrated_multimodal_description:\n[Shot 1] Live-action, cinematic. Wide shot of a small pottery studio at night. {char}, wearing a clay-dusted navy work apron over a cream linen shirt, lifts a finished terracotta bowl from the wheel and turns it carefully in warm lamplight. Rain crosses the skylight. The camera pushes in slowly. Nobody speaks. There is no writing anywhere in the picture.\n\noverall_soundscape:\nSoft rain on the skylight, the wheel slowing to a stop, quiet room tone.\n\nnon_diegetic_music:\nN/A',
        promptFor: 'h3',
        intent: { purpose: 'Let the finished work register visually before Tess reacts.', emotion: { start: 'Concentration', end: 'Recognition' }, role: 'coverage' },
        locks: { character_identity: true, wardrobe: true, location: true, look: true, loras: true },
        motion_style: 'live_action',
        animatorNotes: 'The lift is careful and complete before the camera settles.',
        sketch: null,
        voice: null,
        beats: [{ id: 'beat-1', from: 0, to: 5, framing: 'wide', camera: 'Wide shot, slow push in', action: 'Tess lifts and turns the bowl, then holds it still.', expression: 'Focused attention becoming quiet recognition', eyeline: 'At the bowl', lighting: 'Warm task lamp against cool rainy-night ambience', sound: 'Rain and the wheel slowing', motion_principles: ['weight', 'follow_through'], storyboardPrompt: 'Storyboard reference, wide pottery studio at night, Tess lifting a terracotta bowl from the wheel in warm lamplight, rain on the skylight, no labels or text.', image: null }]
      },
      {
        id: 'shot-2',
        action: 'Tess smiles down at the bowl and speaks quietly to herself.',
        staging: 'Tess remains at the wheel screen-left, both hands supporting the bowl.',
        camera: 'Close-up, static',
        ends: 'Tess lowers the bowl slightly, still smiling.',
        characters: ['cast-tess'],
        speaker: 'cast-tess',
        line: "That's the one.",
        seconds: 5,
        seed: 4243,
        character: 'cast-tess',
        prompt: 'integrated_multimodal_description:\n[Shot 1] Live-action, cinematic. Close-up of {char} in the pottery studio at night, wearing a clay-dusted navy work apron over a cream linen shirt. She looks at the terracotta bowl supported in both hands and smiles with quiet satisfaction. {char} (S1) says: <d>[English] That\'s the one.</d> She lowers the bowl slightly. The camera remains still.\n\noverall_soundscape:\nSoft rain at the skylight, her close natural voice, gentle room tone.\n\nnon_diegetic_music:\nN/A',
        promptFor: 'h3',
        intent: { purpose: 'Pay off the attempt with one small moment of satisfaction.', emotion: { start: 'Recognition', end: 'Satisfaction' }, role: 'reaction' },
        locks: { character_identity: true, wardrobe: true, location: true, look: true, loras: true },
        motion_style: 'live_action',
        animatorNotes: 'Keep the voice barely above the room tone.',
        sketch: null,
        voice: null,
        beats: [{ id: 'beat-2', from: 0, to: 5, framing: 'close', camera: 'Close-up, static', action: 'Tess smiles and lowers the bowl slightly.', dialogue: "That's the one.", expression: 'Quiet satisfaction', eyeline: 'Down at the bowl', lighting: 'Soft warm face light, cool background', sound: 'Close voice over gentle rain', motion_principles: ['micro_expression'], storyboardPrompt: 'Storyboard reference, close-up of Tess smiling down at a terracotta bowl in a rainy-night pottery studio, warm soft light, no labels or text.', image: null }]
      }
    ]
  }],
  screenplay: 'Title: One More Try\n\nINT. POTTERY STUDIO - NIGHT\n\nRain taps the skylight. Tess lifts a finished bowl off the wheel and turns it in the light.\n\nTESS\n(to herself)\nThat\'s the one.\n',
  documentation: {
    productionNotes: 'Two quiet shots. Preserve the same bowl, apron, studio and screen side across both shots.',
    continuityNotes: 'Tess remains screen-left. Both hands support the bowl until the final small lowering motion.'
  },
  extensions: {}
}

export const PREPRODUCTION_AGENT_INSTRUCTIONS = `# Techlit Studio preproduction agent

Create a complete, editable film-preproduction package for Techlit Studio. Work from the person's idea; do not render video, call paid services, or invent credentials. Ask for missing story decisions only when they materially change the film.

## Deliverables

Return a folder (or ZIP) containing:
- preproduction.json: the complete structured source, following preproduction.schema.json.
- screenplay.md: the screenplay in reading order.
- production-notes.md: creative, continuity and production notes.
- assets/: optional relative image and audio files referenced by the JSON.

The JSON is canonical. It must use format "ivstudio.preproduction" and version 1. Keep the same IDs in every reference. Use acts -> scenes -> shots -> timed beats. Give every shot its exact H3 prompt; do not leave "write this later" placeholders. Keep extra information in documentation or extensions, not inside an executable file.

## Craft library

This kit bundles director-skills/ (MIT, github.com/0xhughs/director-skills): filmmaking craft references for story development, screenplay scenes, shot lists, visual bibles, cinematic image and video prompting, continuity, style, model adaptation and prompt diagnostics. Read director-skills/SKILL.md first — it routes each task to the right sub-skill. Use it for craft decisions: how scenes turn, how shots cover a scene, how prompts are phrased and revised. It does not change this package's contract: preproduction.schema.json stays canonical. Where the library's templates disagree with the schema, the schema wins — every package must still validate against it.

## Content checklist

- Brief: title, idea/logline, audience, genre, tone, aspect and target length.
- Director's craft: when the generation brief carries a DIRECTOR'S CRAFT section, apply its preset grammar, structure beats and named director studies to the screenplay, intents, shots, beats, sound direction and H3 prompts, and record the choices in film.craft (preset, directors, structure).
- Project type: film, song or series. targetSeconds is the total runtime. A series also has episodeCount and optional average episodeSeconds; use acts as episodes with episode numbers and seconds.
- Languages: film.productionLanguage controls all non-dialogue text and documentation (English when omitted). film.language is the primary spoken-dialogue language and languages lists all dialogue languages. Dialogue elements, shots and beats can each name their language.
- Visual direction: look, lighting, lenses and continuity requirements.
- Cast, locations and props: descriptions, outfits, voice notes and relative asset references.
- Scenes: headings, locations, times, ordered action and exact dialogue.
- Shots: action, staging, camera, ends/handoff, cast, speaker, line, seconds, seed, intent (keep text fields under 300 characters; emotion ends under 120, relation notes under 200), locks, motion style and animator notes.
- Beats: no more than five per shot. Times use seconds on quarter-second boundaries, do not overlap, start at 0 and end at the shot duration. Include framing (optional; must be one of extreme-wide, wide, medium, close, extreme-close — put descriptive phrasing like "Wide establishing shot" in camera instead), camera, action, performance, eyeline, dialogue, light, sound and secondary motion where useful.
- Storyboard prompts: one per beat, visually consistent with its beat.
- H3 prompts: one complete prompt per shot in MiniMax H3 format, with the exact spoken line and native sound direction.

## Film and H3 rules

- Shots are 1-15 seconds and one continuous camera take each; 3-10 seconds is usually best.
- At most one speaker in a shot. Shot dialogue must match the screenplay exactly and remain in order.
- Every shot opens from the previous shot's ending positions, props, eyelines and direction of travel unless a deliberate change is documented.
- A shot with no spoken line says "Nobody speaks." in its H3 prompt.
- Text prompts use integrated_multimodal_description:, overall_soundscape:, and non_diegetic_music: (N/A for no music).
- Dialogue in an H3 prompt uses Speaker (S1) says: <d>[English] Exact words.</d> when the speaker has a preset; use the person's name for a made-up character. Replace English with the line's actual language.
- Write all non-dialogue content in film.productionLanguage, defaulting to English: titles, loglines, screenplay headings and action, delivery notes, documentation, character and location descriptions, props, shot fields, intents, beats, storyboard prompts, H3 descriptions and sound direction. Never translate production text into a dialogue language.
- Write only spoken dialogue and sung lyrics in the requested dialogue languages. Preserve code-switching and exact wording; do not translate dialogue into the production language. Mark dialogue elements, shots and beats with their language, and use the matching H3 <d>[Language] tag. Keep every label, instruction and description around the spoken words in the production language.
- For a song, structure the visual story around its intro, verses, choruses, bridge and outro, keep lyrics exact, identify sung delivery, and include the song's timing and musical sound direction.
- For a series, use acts as episodes with episode numbers, titles and seconds. episodeCount describes the season; targetSeconds is the whole season, not one episode.
- Do not use negative instructions to exclude objects. Describe the desired scene positively. The house sentences "Nobody speaks" and "There is no writing anywhere in the picture" are allowed.
- Do not describe an existing LoRA character's face or voice; identity comes from the character preset. Describe clothes, place, camera and action.
- Reference images and voice recordings use relative paths inside assets/. Never use absolute paths, parent-directory paths, URLs, scripts or executables.

## Self-check before delivery

Validate preproduction.json against preproduction.schema.json. Then verify unique IDs, references, scene and shot order, dialogue consistency, shot durations, beat coverage, H3 prompt sections, and that every referenced asset exists at its relative path. Importing the package starts no generation; the person reviews everything in Story Builder first.
`

export const PREPRODUCTION_README = `# Techlit Studio agent kit

Give AGENT_INSTRUCTIONS.md, preproduction.schema.json and the example folder to any AI writer or agent. Ask it for a complete preproduction package in the same shape.

In Story Builder, use Import package for a preproduction.json or ZIP, or Import folder for an unpacked package. Review the validation report and character mapping, then confirm. Import creates an editable film and starts no rendering.

Export preproduction creates the same portable format from the current film, so another AI can revise it and return it.

The kit also bundles director-skills/ — an MIT-licensed filmmaking craft library (github.com/0xhughs/director-skills, (c) 2026 0xhughs; see director-skills/LICENSE). Hand the whole folder to the agent with the kit and tell it to read director-skills/SKILL.md first: it routes story, screenplay, shot-list, prompting and model-export work. The library guides craft; this kit's schema and H3 format remain canonical.
`
