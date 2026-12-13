// The director's craft library: two storytelling presets (Hollywood, Bollywood), each a grammar plus a shelf of
// director craft cards (the techniques, not a persona to clone), and a set of story structures. Story Builder's
// settings pick a preset, up to two directors to study and a structure; the choices land in the external-agent
// prompt (agent-prompt.js) and, after import, on film.craft (preproduction.schema.json).
// The cards are written from published craft breakdowns — Ray's humanist restraint and meticulous framing,
// Ratnam's visual poetry and raw scene talk, Rajamouli's mythic set pieces and interval cliffhangers, Bhansali's
// operatic frames, Kashyap's grime, Dutt's chiaroscuro romance, Nair's ensemble warmth, Akhtar's urbane ache;
// Nolan's braided timelines, Spielberg's restraint-then-release, Fincher's procedural dread, Villeneuve's scale,
// Tarantino's verbal sport, Bong's tonal whiplash, Kurosawa's weather, Wong Kar-wai's longing — and the classic
// grammars each school grew from (cause-and-effect drama; rasa-driven melodrama, songs as story, interval block).

export const DIRECTOR_PRESETS = {
  hollywood: {
    label: 'Hollywood',
    description: 'Cause-and-effect drama: choices turn scenes, subtext under dialogue, emotion restrained and earned.',
    simple: 'Tight and subtle — every scene turns on a choice someone makes, and big feelings stay under the surface until they erupt.',
    grammar: [
      'Cause and effect: every scene ends on a turn caused by a character\'s choice; coincidence may only start trouble, never resolve it.',
      'Show the story through action and image; dialogue carries subtext — never information the picture already shows.',
      'One protagonist, one want. Emotion is restrained and earned: peaks are built to, not started at.',
      'Setup/payoff discipline: plant every payoff at least one scene before it fires.'
    ],
    directors: {
      'christopher-nolan': {
        name: 'Christopher Nolan',
        blurb: 'Time as the antagonist: braided timelines converging on one choice.',
        craft: {
          structure: 'Open in medias res on the story\'s most charged moment, then braid a second timeline (delayed or reversed) that converges with the first at the climax.',
          visual: 'Large-format scale and weighty practical spectacle; frames hold whole systems — vehicles, crowds, architecture — moving together.',
          dialogue: 'Exposition only ever lands mid-crisis, as somebody\'s urgent need, never at rest.',
          sound: 'A ticking clock under tension — brass, breath, machinery — and silence reserved for the instant before impact.',
          emotion: 'Stoic professionals carrying private grief; the feeling lives in what they refuse to say.'
        }
      },
      'steven-spielberg': {
        name: 'Steven Spielberg',
        blurb: 'Wonder through a child\'s eyes; hide the threat, show the face.',
        craft: {
          structure: 'Ordinary world first, wonder discovered; the threat stays off-screen (restraint) until release pays it off.',
          visual: 'Faces before spectacle: the reaction shot is the event. Low, curious camera; shafts of light and practical glow.',
          dialogue: 'Plain speech under extraordinary events; kids and wonderers say the truest things.',
          sound: 'A simple hummable motif for the wonder; wind and stillness before the reveal.',
          emotion: 'Awe, then fear, then earned triumph — the audience is led by the hand.'
        }
      },
      'david-fincher': {
        name: 'David Fincher',
        blurb: 'Procedural dread: an omniscient camera watching plans rot.',
        craft: {
          structure: 'A methodical procedure descends; each step correct on paper, wrong in life, ending one rung lower.',
          visual: 'Slow push-ins, symmetrical composed frames, desaturated palette, glass and screens; the camera never flinches.',
          dialogue: 'Clipped, professional, calm — the subtext is the dread underneath the competence.',
          sound: 'Low pulses and room tone; score as unease, not melody.',
          emotion: 'Cold control fraying; obsession dressed as procedure.'
        }
      },
      'denis-villeneuve': {
        name: 'Denis Villeneuve',
        blurb: 'Monumental scale against tiny humans; one idea per frame.',
        craft: {
          structure: 'Slow converge: opposing forces approach one another across distance and time until they share a single frame.',
          visual: 'Tiny figures against monumental landscape and architecture; stillness, haze, silhouette; one idea per frame.',
          dialogue: 'Sparse; long pauses; sentences that concede more than they say.',
          sound: 'Silence as texture — sub drones, distant rumbles, footsteps too loud in empty space.',
          emotion: 'Awe shading into foreboding; grief held at a distance.'
        }
      },
      'quentin-tarantino': {
        name: 'Quentin Tarantino',
        blurb: 'Dialogue as sport: long scenes of talk hiding a loaded gun.',
        craft: {
          structure: 'Chapters, and chronology bent only where the bend is the point; a casual scene hides lethal stakes.',
          visual: 'Let the scene play in a held frame; violence arrives fast and ugly after long stillness.',
          dialogue: 'Verbal sparring with hidden stakes — digressions, interruptions, status games that reveal character.',
          sound: 'Needle drops and diegetic music; silence dropped like a curtain before violence.',
          emotion: 'Cool amused menace — the audience leans in because the talk is the threat.'
        }
      },
      'bong-joon-ho': {
        name: 'Bong Joon-ho',
        blurb: 'Comedy and dread in the same breath; geography first.',
        craft: {
          structure: 'Genre switch at the midpoint (comedy → thriller → tragedy); the plan works exactly long enough to ruin everyone.',
          visual: 'Show the whole space first — maps, staircases, thresholds — then trap people inside it; vertical blocking as class.',
          dialogue: 'Every character is certain they are the reasonable one; jokes land one beat after the cut.',
          sound: 'Playful score that curdles; environmental sound as class commentary.',
          emotion: 'Tonal whiplash with empathy for everyone, including the antagonist.'
        }
      },
      'akira-kurosawa': {
        name: 'Akira Kurosawa',
        blurb: 'Weather as emotion; crowds moving like choreography.',
        craft: {
          structure: 'Gather the party, march through ordeal; replay the pivotal event from each witness\'s angle when truth is the question.',
          visual: 'Weather cut to feeling — rain, wind, fog, glaring sun; many bodies in coordinated movement; wipes to move time.',
          dialogue: 'A leader\'s short decisive lines against a chorus of fear; decisive speeches before action.',
          sound: 'Rain and wind as score; martial rhythm under action.',
          emotion: 'Heroic fatalism — duty carried with sorrow.'
        }
      },
      'wong-kar-wai': {
        name: 'Wong Kar-wai',
        blurb: 'Longing, measured in timestamps and neon; time slipping.',
        craft: {
          structure: 'Chapters timestamped like diary entries; near-misses and returns — the story is what almost happened.',
          visual: 'Step-printed slow motion, neon, smoke and rain; cramped rooms shot in intimate close-up.',
          dialogue: 'Confessional voiceover against what the frame shows; words arrive late, after the moment has passed.',
          sound: 'Pop songs as memory; clocks and room tone under longing.',
          emotion: 'Romantic melancholy — connection always one step out of time.'
        }
      }
    }
  },
  bollywood: {
    label: 'Bollywood',
    description: 'Rasa-driven melodrama: family at the center, songs as story, star moments, an interval-block twist.',
    simple: 'Big and heartfelt — family comes first, songs carry the feelings, and the hero gets screen-filling moments you cheer for.',
    grammar: [
      'Emotion is the engine: score every beat on the rasa it plays (love, laughter, sorrow, anger, heroism, fear, disgust, wonder, calm) and let the dominant rasa shift at every turn.',
      'Family and community are the center of gravity: stakes are personal before they are public; duty — to parents, teacher, land, word given — drives choices.',
      'Songs and spectacle are story, not decoration: every major turn gets a musical or lyrical beat that states the feeling the scene cannot hold.',
      'Larger-than-life star moments: slow-motion entrances, one-against-many elevation, a signature line or gesture planted early and paid off at the climax.',
      'For runtimes over about ten minutes, place an interval-block twist at the midpoint that redefines the conflict.',
      'Melodrama embraced: feelings are named and shown at once — the audience is invited to feel, not to guess.'
    ],
    directors: {
      'satyajit-ray': {
        name: 'Satyajit Ray',
        blurb: 'Humanist realism: small hopes, everyday dignity, restraint.',
        craft: {
          structure: 'A quiet life meets a change it cannot absorb; the turn is small, permanent, and seen through ordinary routine.',
          visual: 'Meticulous, symmetrical framing; faces and silence carry scenes; nature pressing on the edges of the frame.',
          dialogue: 'Few words, each weighed; the unsaid looms larger than speeches.',
          sound: 'Classical instrumentation as texture; rain, river, household sound.',
          emotion: 'Bittersweet dignity — small hopes against large forces, never sentimental.'
        }
      },
      'guru-dutt': {
        name: 'Guru Dutt',
        blurb: 'Poetic tragedy: longing lit in shadow and smoke.',
        craft: {
          structure: 'The artist or lover against an indifferent world; success arrives already poisoned.',
          visual: 'Chiaroscuro — silhouettes, smoke, light through blinds; song picturizations that externalize longing.',
          dialogue: 'Yearning voiced through lyric and image more than prose.',
          sound: 'Melody as the inner voice; the song is the scene\'s true dialogue.',
          emotion: 'Doomed love; beauty sharpened by loss.'
        }
      },
      'mani-ratnam': {
        name: 'Mani Ratnam',
        blurb: 'Private longing inside public turmoil; rain as motif.',
        craft: {
          structure: 'Love set against politics, faith or war — the couple\'s smallest gesture staged inside history\'s noise.',
          visual: 'A single charged image builds a scene; rain as motif; kinetic crowd tableaux against intimate two-shots.',
          dialogue: 'Raw, fresh everyday talk with charm — attraction shown in conversational rhythm.',
          sound: 'Songs woven into the drama; silence after public noise.',
          emotion: 'Private longing in public turmoil — tenderness under pressure.'
        }
      },
      'ss-rajamouli': {
        name: 'S.S. Rajamouli',
        blurb: 'Mythic spectacle: every act topped by a bigger set piece.',
        craft: {
          structure: 'Plant a weapon, line and oath early; the interval block lands as a colossal cliffhanger; the climax pays every plant off in one breath.',
          visual: 'Maximal scale staged like legend; grand slow-motion elevation; nature itself joins the fight.',
          dialogue: 'Oaths, titles and callbacks; the hero\'s name spoken like a drumbeat.',
          sound: 'Thunderous percussion; a hero\'s motif that returns bigger each time.',
          emotion: 'Thunderous triumph — justice and loyalty larger than life.'
        }
      },
      'sanjay-leela-bhansali': {
        name: 'Sanjay Leela Bhansali',
        blurb: 'Every frame a painting; music is the dialogue.',
        craft: {
          structure: 'Love forbidden by honor or fate; desire escalates through ritual and festival toward sacrifice.',
          visual: 'Opulence — jewel-saturated color, symmetrical grandeur, storms, lamps and mirrors as motifs.',
          dialogue: 'Operatic exchange; often the song is the dialogue and prose only frames it.',
          sound: 'Song as drama — melody carries what words cannot.',
          emotion: 'Operatic love, honor and sacrifice.'
        }
      },
      'anurag-kashyap': {
        name: 'Anurag Kashyap',
        blurb: 'Grime over gloss: crime, moral grey, sudden ugly violence.',
        craft: {
          structure: 'Small compromises chained into doom; the underdog\'s rise and rot told street by street.',
          visual: 'Real locations and lived-in faces; hand-held urgency; violence sudden, ugly, unglamorous.',
          dialogue: 'Improvised-feeling, profane, rhythmic — talk as survival.',
          sound: 'Diegetic racket; a grimy score that stays close to the street.',
          emotion: 'Trapped desperation with dark humor; empathy without absolution.'
        }
      },
      'mira-nair': {
        name: 'Mira Nair',
        blurb: 'Family ensemble as world; documentary warmth.',
        craft: {
          structure: 'A gathering (wedding, homecoming) braids many threads; private reconciliations under communal celebration.',
          visual: 'Documentary warmth under the drama; handheld closeness; color as celebration.',
          dialogue: 'Overlapping family talk; identity negotiated across generations and languages.',
          sound: 'Music as inheritance — wedding, street and radio sound braided.',
          emotion: 'Communal joy with an ache of belonging underneath.'
        }
      },
      'zoya-akhtar': {
        name: 'Zoya Akhtar',
        blurb: 'Contemporary urbane: privilege with a hollow ring.',
        craft: {
          structure: 'A physical journey doubles as self-discovery; the family\'s polish cracks in the second half.',
          visual: 'Clean, designed frames; the sea, the highway and the skyline as mirrors.',
          dialogue: 'Naturalistic, witty; what is not said at the dinner table drives the plot.',
          sound: 'Contemporary songs as interior state; city ambience held close.',
          emotion: 'Quiet dissatisfaction breaking through polished lives.'
        }
      }
    }
  }
}

// Story skeletons the agent writes against. For short runtimes the beats compress — the craft prompt says so.
export const CRAFT_STRUCTURES = {
  'save-the-cat': {
    label: 'Save the Cat (15 beats)',
    beats: 'Opening Image · Theme Stated · Setup · Catalyst · Debate · Break into Two · B-Story · Fun and Games · Midpoint · Bad Guys Close In · All Is Lost · Dark Night of the Soul · Break into Three · Finale · Final Image'
  },
  'heros-journey': {
    label: "Hero's Journey (12 stages)",
    beats: 'Ordinary World · Call to Adventure · Refusal · Mentor · Crossing the Threshold · Tests, Allies and Enemies · Approach · Ordeal · Reward · The Road Back · Resurrection · Return with the Elixir'
  },
  'pixar-spine': {
    label: 'Pixar story spine',
    beats: 'Once upon a time… · Every day… · Until one day… · Because of that… · Because of that… · Until finally… · Ever since then… — plus the moral the story proves'
  },
  'bollywood-masala': {
    label: 'Masala (Indian mainstream)',
    beats: 'Cold-open hook → world and family established → inciting spark → romance / friendship / comedy track woven in → interval-block twist → escalation, sacrifice, betrayal → climax confrontation where every plant pays off → resolution with celebration'
  }
}

export const MAX_STUDY_DIRECTORS = 2

// The chosen preset's director shelf.
export function directorsOf(preset) {
  return Object.entries(DIRECTOR_PRESETS[preset]?.directors || {}).map(([id, card]) => ({ id, ...card }))
}

// The DIRECTOR'S CRAFT section for the external-agent prompt; [] when nothing was chosen.
export function craftPromptSection(craft = {}) {
  const { preset, directors = [], structure } = craft || {}
  const lines = []
  const grammar = DIRECTOR_PRESETS[preset]?.grammar
  if (grammar) {
    lines.push(`- Preset grammar (${DIRECTOR_PRESETS[preset].label}):`)
    for (const rule of grammar) lines.push(`  • ${rule}`)
  }
  const chosen = (Array.isArray(directors) ? directors : []).filter((id) => DIRECTOR_PRESETS[preset]?.directors?.[id])
  for (const id of chosen.slice(0, MAX_STUDY_DIRECTORS)) {
    const card = DIRECTOR_PRESETS[preset].directors[id]
    lines.push(`- Study ${card.name}: structure — ${card.craft.structure} Visual language — ${card.craft.visual} Dialogue — ${card.craft.dialogue} Sound — ${card.craft.sound} Emotional register — ${card.craft.emotion}`)
  }
  const skeleton = CRAFT_STRUCTURES[structure]
  if (skeleton) lines.push(`- Structure (${skeleton.label}): hit these beats in order — ${skeleton.beats}.`)
  if (!lines.length) return []
  return [
    "DIRECTOR'S CRAFT — apply this to the screenplay, every scene's intent, every shot, beat, sound direction and H3 prompt:",
    ...lines,
    'THE SPINE — state these before writing any scene, and make every scene turn serve them: THEME (one line). PROTAGONIST\'S WANT (one line) and NEED (one line).'
  ]
}
