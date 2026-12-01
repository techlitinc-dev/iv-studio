# Full AI Movie Production Suite — Gaps and Director's Blueprint

**Status:** Code-informed gap analysis, external research, creative specification, and implementation plan
**Purpose:** Turn IV Studio from a strong AI shot-making application into a complete, director-controlled film production suite
**Scope:** Development, pre-production, virtual production, post-production, delivery, MiniMax H3 prompting, cinematography, mood, performance, and reusable production templates

> **Central direction:** do not build a larger prompt box. Build a production system in which story, performance, camera, references, sound, continuity, approvals, renders, and edits are linked, versioned artifacts. The prompt is one compiled output of that system—not its source of truth.

## 1. Executive assessment

IV Studio already has much of the technical foundation a serious AI studio needs:

- projects organized as film → acts → scenes → shots;
- script import, story and character development, character and location references;
- 165 cinematography setups and 12 scene-coverage plans;
- Shot Contracts, timed beats, motion principles, staging geometry, and film-grammar checks;
- H3 text, keyframe, reference, and continuation workflows;
- recurring actors, LoRAs/RefMods, voices, music, sounds, renders, rankings, take review, and comparison;
- render queues, cloud execution, cost controls, dailies, an editor, exports, MCP automation, and a planned Blender round trip.

The gap is not a lack of generation features. The gap is **creative and operational integration**:

1. Direction is distributed across several pages and data structures rather than unified in one director workspace.
2. The structured camera vocabulary is much smaller than the language used on a real shot list.
3. Acting is represented mainly by intent, emotion, expression text, and animation principles—not a complete performance brief with objectives, actions, subtext, listening, physical behavior, and vocal delivery.
4. H3's official mode-specific structures exist in parts of the app, but need one validated compiler, capability matrix, and golden-test suite.
5. Continuity needs to become a persistent state ledger across shots, scenes, acts, assets, and editorial revisions.
6. Production paperwork, approvals, revision dependencies, editorial stages, sound finishing, color finishing, and final QC are incomplete.
7. Presets are mostly prompt snippets. A production suite needs parameterized, inheritable, testable creative templates with compatibility rules and outcome evidence.

The correct product is a **director's operating system for probabilistic footage**. It should preserve human taste, make uncertainty visible, support retakes without destroying good work, and treat every generated clip as a take—not an unquestionable final.

**Immediate module priority:** the first unified creative surface should be the **Story Builder** specified in section 16, followed by its **Storyboard generation and Blender VSE reference workflow** in section 17. Story Builder brings generated-story editing, scene and shot construction, professional beat timelines, AI change review, playback, and revision safety into one workspace. The storyboard workflow turns the approved beats into low-cost reference images and branches cleanly to video generation or a timing-accurate Blender VSE handoff. These surfaces should unify Story Refine, the project board, Shot Drawer, Create's beat controls, and Story Explorer rather than add another isolated story page.

## 2. Evidence and terminology

This document distinguishes:

- **Present in code:** confirmed in the current checkout.
- **Partial:** useful implementation exists but does not yet form a complete production workflow.
- **Planned elsewhere:** already described in `production.md` or `blenderintegration.md`, but not confirmed as implemented here.
- **Missing:** no complete implementation was found in this audit.
- **H3 Core:** explicitly described by MiniMax's official H3 documentation.
- **Validate:** legitimate film language or product behavior that must be tested against the selected model; not a guaranteed H3 control.

Priorities:

- **P0:** required for a coherent director-controlled film workflow.
- **P1:** required for a professional end-to-end production release.
- **P2:** advanced scale, collaboration, specialization, or optional infrastructure.

“Every angle” and “every mood” are not finite creative categories. The catalogs below cover the standard production vocabulary and provide a custom, versioned extension mechanism. They must not all be inserted into one prompt.

## 3. What should be preserved, not rebuilt

| Existing asset | Why it matters | Required evolution |
| --- | --- | --- |
| `src/service/productions.js` | One production model links acts, scenes, shots, prompts, references, takes, guidance, and rough cuts. | Add revisioned creative artifacts, persistent continuity, approvals, and dependency invalidation without replacing the production model. |
| `src/service/contract.js` | Shot intent, objectives, obstacles, emotional turn, locks, motion styles, and animation principles already exist. | Extend into a full shot and performance contract; expose one consistent editor everywhere. |
| `src/service/beats.js` | Up to five timed beats can carry action, camera, dialogue, expression, lighting, sound, eyeline, and motion tags. | Retain for short shots; add load balancing, frame-accurate validation, and a scene-level timeline above it. |
| `src/service/camera.js` | Five shot sizes, six angles, twelve movements, and three speeds provide a clean starting point. | Expand into orthogonal shot size, angle, perspective, lens, composition, focus, movement, rig, amplitude, direction, speed, and motivation fields. |
| `src/service/staging.js` | Screen-side blocking, eyelines, camera projection, 180° checks, and previs are concrete differentiators. | Make staging state persistent across cuts and feed Blender with the same coordinates and IDs. |
| `src/service/grammar.js` | Deterministic and judgment-based film-language advice can warn without preventing intentional rule breaks. | Add scene/act pacing, coverage sufficiency, setup/payoff tracking, and director-approved exceptions. |
| `resources/slate/` | 165 cinematography setups and 12 coverage plans already provide breadth and example imagery. | Keep the source material and notice; wrap it in a normalized template schema with inheritance, parameters, and validation. |
| `src/service/h3guide.js` | MiniMax's official prompt guides are pinned, hashed, licensed, and loaded for writers. | Use the same pinned guidance for deterministic compilation and validation, not only writer instructions. |
| `src/service/productions.js` `withRoom` | Full-reference prompts already use the six official sections and reference-retention relationships. | Generalize this into the shared Ref2VA compiler with reference budgets and golden fixtures. |
| `src/service/review.js` | Take review checks brief adherence, timing, repeated failures, speech, and concrete next actions. | Extend to scene joins, full-motion inspection, sound, performance, continuity, and final-film QC. |
| `src/service/{voices,music,sounds,edits}.js` | Dialogue, songs, effects, timeline editing, loudness, and exports already exist. | Connect them through cue sheets, stems, ADR, mix revisions, and delivery gates. |
| `production.md` | A feature-film production-house workflow is already outlined. | Treat it as the operational baseline; this document adds the creative/director and model-compiler layers. |
| `blenderintegration.md` | A detailed 3D staging, previs, guidance, and audio round trip is planned. | Reuse the same camera, staging, audio, and continuity IDs rather than inventing a Blender-only vocabulary. |

## 4. MiniMax H3 research: requirements for the suite

### 4.1 Official capabilities and production implications

MiniMax's [official model card](https://huggingface.co/MiniMaxAI/MiniMax-H3) describes H3 as an omni-modal video/audio system with:

| Capability | Official guidance | Suite implication |
| --- | --- | --- |
| Output duration | 4–15 seconds | Design films as edited shots. Do not promise a coherent feature in one generation. |
| Frame rate | 24 fps | Store beat boundaries on the actual frame grid and probe returned media. |
| Audio | 32 kHz stereo | Keep generated sound, external voice lines, and the final mix as separate provenance layers. |
| Text/keyframe model | Zero, one, or two images; text, first-frame, last-frame, and first+last-frame paths | Map the UI to T2VA, I2VA, L2VA, and FL2VA explicitly. Verify the existing graph before advertising last-frame-only mode. |
| Reference model | Up to 9 images, 3 videos, and 3 audio clips; mixed maximum 12 files; per-clip and total-duration restrictions apply | Add a reference-budget validator before upload/render, with role priority and a visible cost/complexity warning. |
| Context processing | MiniMax strongly recommends H3-Context-IR or following its prompting guidance | IV Studio's creative contract → mode-specific compiler is the local equivalent of that preprocessing layer. |
| High-resolution workflow | H3-Regenerate-2K is a separate official workflow and is not included in the initial open-source module | Do not label local upscaling as official H3 2K regeneration. Add the hosted workflow only as an optional, priced integration. |

The official [H3 prompt-writing skill](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/SKILL.md) requires selecting the input mode first and preserving its exact field names, section order, labels, and timing notation.

### 4.2 Required mode mapping

| IV Studio creative mode | H3 mode | Prompt requirement |
| --- | --- | --- |
| Text shot | T2VA | `integrated_multimodal_description`, `overall_soundscape`, `non_diegetic_music`. |
| First frame only | I2VA | Exact 0.00-second alignment instruction first, then first-frame anchor → action onset → development → result/reaction. |
| First and last frame | FL2VA | Exact alignment for both images, then an observable continuous path that lands on the last frame. Prefer one shot unless cuts are intentional. |
| Last frame only | L2VA | Exact final-time alignment, plausible earlier state, then convergence into the supplied final composition. Confirm graph support separately. |
| Reference pictures/video/audio | Ref2VA | Six sections with stable `<Subject N>`, `<Picture N>`, `<Video N>`, and `<Audio N>` roles. |
| Continue an existing clip | Ref2VA video continuation | Six sections; identify `<Video N>` as the continuation source and specify the state and audio relationship carried forward. |
| Edit/retake an existing clip | Ref2VA video editing | Six sections; distinguish direct video editing from merely using video as visual guidance. |
| External voice line | Ref2VA plus shot voice-line pipeline | Distinguish copied audio from voice-timbre reference; preserve exact dialogue and speaker identity. |

### 4.3 Base-mode compiler rules

From MiniMax's [base prompt guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/base-en.txt):

- Put the required keyframe-alignment instruction before all other content when applicable.
- Write visuals, action, shots, speakers, dialogue, singing, and diegetic sound in playback order.
- Start `[Shot 1]` without a timestamp; later shots use strictly increasing cut times inside the effective duration.
- Use camera **motion type + meaningful amplitude + meaningful speed** in natural English. Do not stack disconnected keywords at the end.
- Keep speaker IDs stable across shots. Use `(S1,S2)` for simultaneous speech.
- Keep only language and exact spoken content inside `<d>`. Put speaker, delivery, and action outside it.
- Use `says in an off-screen voiceover` and state that the visible person's lips remain closed.
- Use `<scenetrans>` when dialogue continues across a cut and `<cutoff>` for intentional truncation.
- Put visible scene text in double quotation marks without rewriting it.
- Keep `overall_soundscape` to ambience, action sounds, and non-verbal human sounds.
- Keep audience-only score in `non_diegetic_music`, described by instrumentation, tempo, rhythm, and dynamics—not abstract emotional labels.

### 4.4 Full-reference compiler rules

From MiniMax's [Ref2VA guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/ref-en.txt), emit exactly:

1. `subject_definitions`
2. `summary`
3. `retention_analysis`
4. `detailed_description`
5. `overall_soundscape`
6. `non_diegetic_music`

The suite must preserve label meaning in every section. A reference is not a generic “match this” instruction:

| Reference role | Examples | Retention behavior |
| --- | --- | --- |
| Identity | face, body, hair, age, distinguishing features | `fully_preserved` when identity must remain fixed. |
| Wardrobe/product | cut, fabric, pattern, logo, accessories | Usually `fully_preserved` for locked design; face-only images do not lock the clothes. |
| Environment | geography, landmarks, set dressing, materials | Preserve spatial layout unless the camera reveals a documented new area. |
| Composition/keyframe | first frame, last frame, storyboard viewpoint | Anchor the exact intended frame or planning role, not identity by accident. |
| Motion/blocking | camera path, subject movement, choreography, timing | Usually `partially_preserved`; explicitly exclude the reference's look when using grey previs. |
| Style | palette, texture, light, rendering treatment | Often `weak_reference` or `attribute_transfer`; say what changes and what stays. |
| Video structure | cuts, pacing, editing source, continuation state | Distinguish structural reference from direct editing/continuation. |
| Audio copy | exact voice line, soundtrack, ambience | `fully_copy` or `partially_copy`; do not describe copied audio as merely inspirational. |
| Audio reference | timbre, cadence, rhythm, music style | `reference` or `weak_reference`; do not copy unrelated source dialogue. |

### 4.5 Cross-model cinematic research translated into house rules

Runway's [Gen-4 prompting guide](https://help.runwayml.com/hc/en-us/articles/39789879462419-Gen-4-Video-Prompting-Guide) recommends simple direct prompts, positive phrasing, motion-focused image-to-video direction, and adding one new element at a time. OpenAI's [Sora 2 prompting guide](https://developers.openai.com/cookbook/examples/sora/sora2_prompting_guide) recommends storyboard-like specificity, one plausible action and clear camera behavior, concrete actions in beats, consistent lighting logic, controlled single-variable edits, and simplifying repeated failures. These are not H3 guarantees, but they support IV Studio's existing directing method.

House rules:

- **One shot, one dramatic job.** A cut must add information, viewpoint, state, space, or time.
- **One primary subject action and one primary camera move per short generation.** Add complexity only after the simple take works.
- **Direct visible and audible facts.** “She is heartbroken” is intention; “she stops folding the letter, looks away, and exhales before answering” is playable direction.
- **Positive composition, not negative-prompt stuffing.** IV Studio's existing H3 checker already treats negative wording cautiously. Say what the frame contains and how it behaves.
- **A mood is a coordinated recipe, not an adjective.** Convert it into framing, light, color, movement, performance, sound, and duration.
- **References outrank adjectives for identity and geometry.** Use clean, role-specific references and assign their priority.
- **Preserve accepted work.** Retakes change one named variable and retain prompt/reference/seed lineage.
- **A prompt is a wish, not proof.** Review the actual moving image and sound before approval.
- **Edit for control.** Generate coverage and handles; do not ask one long generation to solve the entire scene.
- **Escalate intelligently.** Simplify action → improve/change reference → shorten/split → use clean stretch/editorial solution → try another model. Do not repeatedly add adjectives.

MiniMax's [3D animation workflow](https://github.com/MiniMax-AI/MiniMax-H3/tree/main/skills/3d-animation-short-generator) independently reinforces story-first planning, character/environment cards, ordered shot tables, approval gates, single-shot generation, final QC, and per-shot fallback. Its [shot-table specification](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/3d-animation-short-generator/references/shot-table-spec.md) adds explicit continuity handoffs, spatial/identity anchors, per-second action/camera/spatial/audio/handoff directives, and validation. IV Studio should generalize those ideas across live action and animation rather than copy the style-specific content.

## 5. Director-led production workflow and approval gates

```text
Development
  Brief → theme/story/character arcs → screenplay revision → script lock
       ↓ approval: story lock
Design
  Cast/performance bibles → world/location bibles → lookbook → asset approval
       ↓ approval: design lock
Scene planning
  Scene contract → coverage → continuity plan → shot contracts → storyboard/animatic
       ↓ approval: storyboard lock
Previs and preflight
  Staging/Blender → reference map → engine/mode → prompt compile → cost/time/risk check
       ↓ approval: shot ready to film
Production
  Draft takes → review motion/sound/performance → retake ladder → selects → finish
       ↓ approval: shot final
Post
  Assembly → rough cut → fine cut → continuity/grade/VFX → dialogue/ADR/foley/music/mix
       ↓ approval: picture lock and sound lock
Delivery
  Caption/title/credit checks → technical QC → creative QC → masters/versions/archive
```

Every gate stores approver, timestamp, source revision, notes, and downstream invalidations. “Continue” is never a substitute for reviewing a changed artifact. Agents propose changes and show diffs; the director owns locks and approvals.

## 6. Gap analysis

### 6.1 Creative direction and story

| Priority | Current evidence | Gap | Required deliverable |
| --- | --- | --- | --- |
| P0 | Projects, treatment, acts, scenes, screenplay import, Shot Contracts, and planning tools exist. | No single director workspace shows story intent, current revision, creative locks, outstanding decisions, and next approval. | **Director Workspace:** story/look/cast/scene/shot panels, approval queue, change diff, intentional overrides, and current source of truth. |
| P0 | Script and scene/shot editing exist. | `production.md` still calls for script revisions and lock; automatic downstream invalidation can destroy or fragment approved work. | Screenplay revisions, scene-lock states, change diff, affected-shot map, selective reapproval, restore. |
| P0 | Shot intent has objective, obstacle, reveal, turn, emotion, and role. | Scenes lack a formal dramatic contract. | Scene contract: protagonist, want, opposition, stakes, turn, value change, setup/payoff, entrance/exit emotional states, required information, and runtime target. |
| P0 | Shot roles cover coverage, transition, reaction, and pause. | No scene-level check proves the dramatic turn is actually filmed or that required coverage exists. | Coverage sufficiency and “who/what/where/when/why this shot” validation, with intentional minimal-coverage support. |
| P1 | Story Explorer, story maps, script writing, and beats exist. | Long-form character arcs, setups/payoffs, pacing, and theme tracking are not one revisioned system. | Series/film beat map, character-arc tracks, setup/payoff ledger, runtime and act pacing view. |
| P1 | Character bibles include look, manner, voice, and image roles. | Psychology and performance history are thin. | Performance bible: want/need, wound, contradiction, relationships, objectives, tactics, physical/vocal baseline, emotional range, forbidden caricatures. |
| P1 | Lookbooks turn a named/described look into physical language and remove source names. | No scene-level look arcs or transformation plan. | Look arc by act/scene: palette, light, texture, lens, camera energy, production design, and intentional deviations. |
| P2 | Shorts and features are the primary model. | Episodic, anthology, commercial, documentary, music-video, and social deliverables need different templates and gates. | Production-type profiles that reuse the same core artifacts without forcing a three-act narrative. |

### 6.2 Camera, lighting, production design, and performance

| Priority | Current evidence | Gap | Required deliverable |
| --- | --- | --- | --- |
| P0 | `camera.js` has 5 shot sizes, 6 angles, 12 movements, and 3 speeds; Slate adds many snippets. | Standard shot-list vocabulary is not fully structured: OTS, two-shot, insert, profile, 3/4, aerial, worm's-eye, dolly-zoom, whip pan, rack focus, amplitude, composition, and focus are incomplete or free text. | Expanded orthogonal camera schema in section 8, with H3 Core phrases and model-validation status. |
| P0 | Camera movement can have pace and beat-level motivation. | H3 officially describes type, amplitude, and speed, but amplitude and direction are not consistently structured. | Movement type, direction, amplitude, speed, rig, subject/target, motivation, and start/end framing. |
| P0 | Lookbooks include lighting and texture; beat lighting is free text. | No reusable lighting plot or motivated-source continuity. | Lighting schema: key/fill/rim/practical, quality, direction, color, exposure intent, atmosphere, time/weather, and continuity baseline. |
| P0 | Timed beats and motion principles cover animation and some micro-expression behavior. | Acting is not a complete playable brief. | Performance schema in section 10: objective, action verb, subtext, emotion arc, intensity, physical action, listening, reaction, gesture, facial behavior, voice, pauses, interactions, and end pose. |
| P1 | Staging board tracks up to four people and the camera. | Props, wardrobe state, set landmarks, crowd behavior, vehicles, animals, and effects are not equal continuity citizens. | Typed scene-element model with per-shot state, tracking, references, and continuity warnings. |
| P1 | Location pictures and multiple angles exist. | No full production-design package. | Location bible: floor plan, entrances, windows/light sources, landmarks, geography, set dressing, time/weather variants, and approved views. |
| P1 | 165 setup snippets offer film stocks, lenses, light, rigs, and moods. | Snippets are not parameterized and may conflict when stacked. | Template inheritance and conflict resolver: scene/shot overrides, priority, mutually exclusive fields, “why this changed” explanation. |
| P2 | LoRAs and custom models are supported. | Creative choices are not backed by per-model benchmark evidence. | Model capability matrix and template recommendations based on measured outcomes, not marketing labels. |

### 6.3 H3 compiler, references, and generation control

| Priority | Current evidence | Gap | Required deliverable |
| --- | --- | --- | --- |
| P0 | Official base/ref guides are pinned and loaded; `withRoom` already emits six Ref2VA sections. | Guidance is distributed among writers and service-specific builders, so schema drift is possible. | One `H3Compiler` for all modes, with deterministic assembly, schema validation, version/guide commit, and golden fixtures. |
| P0 | Text, first/last-frame, reference, and Continue modes exist. | Last-frame-only L2VA needs explicit verification; official mode names and limits are not one capability contract. | Mode/capability matrix, last-frame route test, reference limits, duration/frame/audio probes, and honest unsupported-state UI. |
| P0 | Reference roles exist for faces, rooms, sketches, previs, guidance, and audio. | No universal reference manifest with priorities, budgets, retention types, conflicts, and source provenance. | Reference map with stable IDs, role, target subject, retention marker, priority, crop/trim, license/consent, and expected appearance. |
| P0 | Prompt lint checks many H3 mistakes, dialogue load, missing references, and negative phrasing. | Full six-section/reference/speaker/timing validation is not one reusable contract. | Official-schema lint: required fields/order, unresolved labels, speaker map, voiceover lip rule, cut times, `<scenetrans>`, `<cutoff>`, and audio section separation. |
| P0 | Seeds, prompt history, draft/standard, speed presets, and run diffs exist. | Creative parameters, engine parameters, and compiled prompt can blur together. | Separate creative contract, engine parameters, raw director text, compiled prompt, compiler version, and response metadata. Verbatim mode remains available. |
| P1 | Review remembers repeated failures and changes its recommended fix. | Retry policy is not a shared per-shot ladder with budgets and evidence. | Budgeted retake policy: simplify → reference → split/shorten → clean stretch/edit → alternate model, with human approval and stop reasons. |
| P1 | H3 finishes and other enhancers exist. | Official H3-Regenerate-2K and local finishing are different workflows. | Clearly named finish providers, price/quality/likeness comparisons, and optional hosted official 2K route. |
| P2 | H3 and Seedance are available; custom workflows exist. | Template behavior varies by model. | Model adapters that compile the same creative contract differently and record capability fallbacks without silently changing intent. |

### 6.4 Continuity, coverage, and editorial

| Priority | Current evidence | Gap | Required deliverable |
| --- | --- | --- | --- |
| P0 | Scene continuity check, screen-side geometry, 180°/exit/eyeline checks, and shot-ending fields exist. | State is mostly checked between adjacent descriptions, not maintained as a durable cross-shot ledger. | Continuity ledger for identity, hair/wardrobe, props, injuries, vehicles, weather, light, time, geography, axis, gaze, movement, emotion, and audio. |
| P0 | Twelve coverage plans are present. | No custom coverage builder, dependency graph, or proof that planned shots can cut together. | Template-driven coverage editor with required/optional slots, matched-pair settings, incoming/outgoing states, and edit-sufficiency preview. |
| P0 | Animatics and rough cuts exist. | Storyboard, previs, take, and edit revisions are not one dependency graph. | Artifact lineage: script → shot → board → references → prompt → takes → select → edit clip. Changed upstream assets mark exact downstream items stale. |
| P1 | Editor supports substantial timeline operations and exports. | `production.md` still calls for assembly/rough/fine/picture-lock stages. | Editorial stages, lock behavior, revision compare, change notes, and protected approved sequences. |
| P1 | Review evaluates individual takes; continuity tools inspect planned scenes. | No automated join review of actual selected clips. | Actual-cut review: match action, spatial direction, identity/light drift, audio bridges, pacing, repeated information, and missing reaction/cutaway. |
| P1 | Retake, extend, bridge, fill gap, reframe, and effects exist. | No shot-specific repair decision tree tied to cost and continuity risk. | Repair planner: trim, clean stretch, insert, reaction, ADR, reframe, local retake, full regeneration—with predicted side effects. |
| P1 | Titles and end card exist. | Full credits and versioning are planned rather than complete. | Main/end titles, credits, legal cards, subtitles, localization versions, and textless masters. |
| P2 | Long films are supported by the data model. | Large-scene editorial navigation and collaborative review may become difficult. | Sequence packages, reels/chunks, comments/annotations, and merge-safe editorial revisions. |

### 6.5 Sound, finishing, delivery, and production operations

| Priority | Current evidence | Gap | Required deliverable |
| --- | --- | --- | --- |
| P0 | H3 native audio, external voice lines, music, sounds, and editor loudness exist. | Sound is not planned as a scene cue sheet with dialogue/ADR/foley/ambience/music ownership. | Sound cue sheet and stem model linked to shots, speakers, timecodes, sources, and revisions. |
| P1 | Dub, Whisper, spoken lines, music, sounds, and loudness export exist. | ADR workflow, intelligibility review, ducking, mix versions, and sound-lock checklist are incomplete. | Dialogue edit/ADR, foley/ambience coverage, music cues, ducking, stem exports, mix review, and sound lock. |
| P1 | Join smoothing and consistency checks exist or are planned; image relight and finishing tools exist. | No complete shot-matching/grade workflow with before/after approval. | Color decision list, shot match, exposure/white-balance/contrast/saturation controls, scopes where feasible, and grade versioning. |
| P1 | Export formats, loudness presets, and NLE interchange exist. | Delivery lacks complete creative/technical sign-off and reproducible archive. | Delivery profiles, QC report, checksums, source/project/manifest archive, rights/provenance manifest, and rebuild instructions. |
| P1 | Scheduling, breakdown, DOOD, queue, and cloud ledgers exist; `production.md` plans the rest. | Film budget, call sheets, shoot-day reports, circle takes, reshoot reasons, and daily approvals are incomplete. | Implement the operational sections of `production.md` against the same artifact/revision graph. |
| P1 | Terms and model/license displays exist. | Production rights are not tracked per asset and performer. | Consent/release records, asset source/license, allowed use, model/version, and delivery restrictions. |
| P2 | Cloud queue and spend controls exist. | Feature-scale rendering needs better planning and evidence. | Capacity forecast, cost per approved minute, failure/retake cost, cache reuse, and benchmarked multi-pod scaling. |
| P2 | Local projects and MCP are strong for one operator. | No complete team-review/collaboration model. | Shareable review packages, timecoded comments, roles, approval identities, and conflict-safe merges. |

## 7. Target creative architecture

### 7.1 Source-of-truth layers

```text
Film Bible
  ├── Story / theme / audience / runtime / format
  ├── Character + performance bibles
  ├── World / location / production-design bibles
  └── Look + sound bibles
        ↓ inherited, with explicit overrides
Script Revisions → Scene Contracts → Coverage Plans → Shot Contracts
                                                        ├── camera + lighting
                                                        ├── performance + beats
                                                        ├── staging + continuity
                                                        ├── reference manifest
                                                        ├── sound cues
                                                        └── approvals + locks
                                                              ↓
                                              Model Adapter / H3 Compiler
                                                              ↓
                                              Engine Request + Compiled Prompt
                                                              ↓
                                              Takes → Reviews → Selects → Edit
                                                              ↓
                                              Grade / Mix / QC / Delivery
```

Rules:

- Creative fields are model-neutral. Engine parameters are model-specific.
- Prompt text is compiled and reproducible. Manual prompt edits create an explicit override.
- Every artifact has an ID, revision, parent revision, author, approval state, and content hash.
- Locks are field-level and survive writers, templates, batch jobs, and agents.
- An upstream change marks dependents stale; it does not silently regenerate them.
- Every generated take records the exact contract, references, prompt, compiler, engine, parameters, seed, and source assets.
- The current approved artifact is explicit. “Latest created” is not automatically “approved.”

### 7.2 Extended Shot Contract

```yaml
shot:
  id: SC03_SH07
  scene_id: SC03
  revision: 12
  duration_frames: 144
  fps: 24
  intent:
    purpose: Reveal that Mara chooses to stay.
    objective: Make her brother leave without her.
    obstacle: He assumes she will follow.
    turn: His certainty becomes understanding.
    emotion: { start: defensive, end: resolved }
    role: coverage
  framing:
    size: medium_close
    design: clean_single
    angle: eye_level
    orientation: three_quarter_front
    perspective: objective
    lens: { mm: 50, family: spherical, depth_of_field: shallow }
    composition: [rule_of_thirds, negative_space_right, foreground_doorframe]
    focus: { initial: Mara_eyes, end: Mara_eyes }
  movement:
    type: dolly
    direction: in
    amplitude: small
    speed: slow
    rig: locked_or_slider
    motivation: Her decision becomes unmistakable.
  performance:
    action_verb: reassure
    subtext: I love you, but my life is here now.
    intensity: 2
    physical: She lowers the packed bag and plants both feet.
    secondary_motion:
      intensity: 1
      responses:
        - Bag handles swing once after the bag lands.
        - Her coat settles against her legs after she stops.
    micro_performance: One quiet breath, a delayed blink, and relaxed fingers.
    listening: Watches him until he finishes; blink and small jaw release.
    face: Brow tension eases; restrained eye contact.
    voice: Low, warm, measured, one breath before the line.
    dialogue: <d>[English] I am home.</d>
    end_state: Still, facing him, bag on the floor.
  lighting:
    key: Soft window light from camera left.
    fill: Low warm bounce from the room.
    rim: Weak cool edge from the hallway.
    palette: [amber, cream, muted blue]
  continuity:
    incoming: Bag held in her right hand; brother at doorframe right.
    outgoing: Bag on floor beside her left foot; eyeline unchanged.
    locks: [identity, wardrobe, geography, prop_state, screen_direction]
  references:
    - { label: Subject_1, role: identity, asset: mara_face_v4, retention: fully_preserved }
    - { label: Subject_2, role: location, asset: apartment_wide_v2, retention: fully_preserved }
  audio:
    speaker_map: { Mara: S1, Brother: S2 }
    ambience: Quiet room tone and distant evening traffic.
    music: N/A
  approvals:
    contract: approved
    storyboard: approved
    final: pending
```

Not every shot needs every field. Sparse contracts stay readable; the UI shows advanced fields only when they matter.

## 8. Complete camera and composition option catalog

### 8.1 Implementation labels

- **Core:** directly named in MiniMax's official camera-motion table or prompt examples.
- **Descriptive:** standard cinematography language that can be compiled into natural English but needs outcome validation.
- **Editorial:** usually better achieved through separate shots or the editor than requested inside one generation.

### 8.2 Shot sizes and subject isolation

| Option | Prompt language | Primary dramatic use |
| --- | --- | --- |
| Extreme wide / extreme long | `extreme wide shot` | Scale, isolation, geography, environment as pressure. |
| Very wide | `very wide shot` | Large setting with a readable subject. |
| Wide / long | `wide shot` | Establishing, full blocking, group geography. |
| Medium wide | `medium-wide shot` | Body language plus environment. |
| Full shot | `full-body shot` | Head-to-toe performance, dance, gait, stunts. |
| Cowboy shot | `cowboy shot, framed from mid-thigh upward` | Weapon/hand/prop readiness and body attitude. |
| Medium shot | `medium shot` | Dialogue, gestures, everyday interaction. |
| Medium close-up | `medium close-up` | Intimacy while retaining some gesture. |
| Close-up | `close-up` | Emotion, recognition, decision. |
| Big close-up | `big close-up, face filling most of the frame` | Emotional pressure with reduced environment. |
| Extreme close-up | `extreme close-up` | Eyes, lips, small reaction, sensory detail. |
| Insert | `insert shot of the object` | Plot-critical object or action detail. |
| Detail/macro | `macro detail shot` | Texture, mechanism, touch, material. |
| Clean single | `clean single on Mara` | One character without another performer's shoulder. |
| Dirty single | `single with the other person's shoulder soft in the foreground` | Relationship and spatial tension. |
| Two-shot | `medium two-shot of Mara and Dev` | Shared dynamic, balanced dialogue. |
| Three-shot/group | `group shot of the three siblings` | Group geometry and shifting alliances. |
| Over-the-shoulder | `over-the-shoulder shot favoring Mara` | Shot/reverse-shot dialogue with foreground anchor. |
| Over-the-hip | `over-the-hip shot favoring Mara` | Physical confrontation or action-oriented dialogue. |
| Reaction | `close reaction shot of the listener` | Listening, realization, emotional counterpoint. |
| Cutaway | `cutaway to the unattended kettle` | Time, parallel detail, editorial release, foreshadowing. |
| Establishing | `wide establishing shot` | Place, time, weather, spatial orientation. |
| Master | `wide master shot covering the entire action` | Editorial spine and complete performance. |
| Point-of-view | `POV shot from Mara's perspective` | Embodied viewpoint and attention. |

**Gap to close:** the current five-size enum should become size + design + subject count + narrative function. A close-up, insert, reaction, and clean single are not interchangeable fields.

### 8.3 Camera height, angle, orientation, and perspective

Keep these as separate axes. “Low angle” is height/angle; “profile” is orientation; “POV” is narrative perspective; “Dutch” is roll.

| Category | Options | Directional meaning to test, not a law |
| --- | --- | --- |
| Height/angle | eye level, shoulder level, slightly high, high angle, extreme high, slightly low, low angle, extreme low, knee level, hip level, ground level, worm's-eye | Power, vulnerability, intimacy, observation, scale. |
| Top-down | overhead, top-down, bird's-eye, aerial, drone view | Geography, pattern, choreography, detachment. |
| Orientation | front, 3/4 front left/right, profile left/right, 3/4 back left/right, rear | Recognition, concealment, silhouette, mystery, transition. |
| Roll | level horizon, Dutch left, Dutch right, roll clockwise, roll counterclockwise | Imbalance, disorientation, stylized energy. |
| Narrative perspective | objective, subjective, POV, overheard, surveillance, screen-in-screen, monitor view | Audience access and information ownership. |
| Optical/special | mirror/reflection, through glass, through foreground obstruction, security camera, body-mounted, underwater, periscope | Mediation, concealment, texture, physical viewpoint. |

**H3 Core angle terms:** eye level, high, low, overhead, Dutch, POV are already represented in IV Studio; MiniMax explicitly lists POV and roll among motion expressions. Other options are **Descriptive** and need a validation fixture.

### 8.4 Movement, rig, and focus

| Type | Variants/options | H3 compilation |
| --- | --- | --- |
| Static | locked off, static frame, fixed surveillance | `The camera holds a static shot.` **Core** |
| Pan | left, right, slow/fast, small/large, whip pan left/right | `Pan Left/Right` with amplitude/speed. Whip = validate. |
| Tilt | up, down, slow/fast, reveal | `Tilt Up/Down`. **Core** |
| Dolly/push | in, out, small/large, slow/fast | `Push In/Pull Out`. **Core** |
| Truck/slider | left, right, lateral reveal | `Truck Left/Right`. **Core** |
| Pedestal | up, down | `Pedestal Up/Down`. **Core** |
| Arc/orbit | left/right, clockwise/counterclockwise, quarter/half/full arc, small/large radius | `Arc Shot` with natural direction and speed. **Core**, full orbit validate. |
| Tracking | follow, lead, backward, side, through environment | `Tracking Shot`, target named. **Core** |
| Zoom | in, out, slow, crash zoom | `Zoom In/Out`; camera body remains stationary. **Core**, crash validate. |
| Dolly zoom | push in while zooming out, or reverse | Describe perspective change explicitly. **Validate**, may need compositing. |
| Handheld | slight/strong shake, shoulder-mounted, documentary | `Shake Slightly/Strongly`. **Core** |
| Roll | clockwise/counterclockwise, Dutch transition | `Roll Clockwise/Counterclockwise`. **Core** |
| Crane/jib | up/down, rise and reveal, descend | Natural crane description. **Validate**; pedestal may be more literal. |
| Steadicam/gimbal | smooth follow, floating walkthrough | Describe stabilized tracking, speed, and path. **Validate** |
| Drone/FPV | aerial approach, fly-through, chase, top-down tracking | Describe altitude/path/subject. **Validate** |
| Body/Snorricam | body-mounted face framing, head-mounted POV | Describe mount and subject motion. **Validate** |
| Vehicle/cable | car mount, cable-cam lateral, chase rig | Describe physically plausible path. **Validate** |
| Rack focus | foreground → subject → background | Name initial and final focal planes and trigger. **Descriptive**; official examples support focus shifts. |
| Focus pull with subject | follow focus on moving person/object | State what remains sharp and what softens. **Descriptive** |
| Reframe | pan/tilt to restore composition after subject moves | Describe motivation and final framing. **Validate** |

Every moving shot can specify `rig`, `target`, `path`, `amplitude`, `speed`, `easing`, and `motivation`. Do not request dolly + orbit + zoom + crane in a five-second shot unless a validated reference video carries the move.

### 8.5 Lens, focus, composition, and texture

**Lens choices:** 14 mm, 18 mm, 24 mm, 28 mm, 35 mm, 40 mm, 50 mm, 65 mm, 85 mm, 100 mm macro, 135 mm, 200 mm; spherical or anamorphic; wide/normal/telephoto compression; shallow/moderate/deep focus. Focal lengths are creative descriptors, not guaranteed optical simulation.

**Composition options:**

- rule of thirds, centered, symmetrical, asymmetrical;
- negative space left/right/above/below, look-room, headroom, lead-room;
- leading lines, natural frame, frame within frame, doorway/window/mirror framing;
- foreground occlusion, layered foreground/midground/background, deep staging;
- silhouette, partial silhouette, backlit outline, edge light;
- low horizon, high horizon, level horizon, Dutch horizon;
- clean frame, dirty frame, over-shoulder anchor, obstructed view;
- one-point/two-point perspective, compressed layers, wide-angle distortion;
- head-to-toe space, room for movement, space for later text/graphics;
- eyeline near lens, off-camera eyeline, direct address;
- balanced two-shot, shifted power composition, visual isolation within a group.

**Texture/finish choices:** clean digital, fine/coarse film grain, halation, bloom, gate weave, softness, diffusion, vignette, chromatic character, natural motion blur, crisp action shutter feel, vintage 16/35 mm treatment, documentary video, polished commercial, tactile stop motion, hand-drawn/2D, stylized 3D. Treat these as look language, not physically accurate camera metadata.

## 9. Lighting, color, atmosphere, and mood

### 9.1 Lighting options

| Axis | Options |
| --- | --- |
| Key quality | hard, soft, diffused, specular, dappled, flickering, low-intensity, overexposed-window, controlled studio |
| Direction | front, 3/4 front, side, short-side, broad-side, back, 3/4 back, top, underlight, camera-left/right |
| Fill | natural bounce, warm bounce, cool bounce, minimal fill, negative fill, high fill, no obvious fill |
| Rim/accent | rim, kicker, edge, hair light, practical accent, background pool, product highlight |
| Contrast | low key, high key, low contrast, high contrast, chiaroscuro, silhouette, softly balanced |
| Portrait patterns | Rembrandt, loop, butterfly, split, broad, short, clamshell; all **Validate** as visual descriptions |
| Motivated sources | window, practical lamp, overhead fixture, television, phone, candle, fire, neon, streetlight, headlights, emergency light, computer, moonlight |
| Time/weather | dawn, golden hour, midday, overcast, dusk, blue hour, night, storm, fog, rain, snow, dust, smoke, humid haze |
| Color | warm tungsten, cool daylight, mixed color temperature, sodium, fluorescent, neon accents, monochrome, restrained complementary palette |
| Atmosphere | clear air, gentle mist, volumetric shafts, suspended dust, rain streaks, drifting smoke, breath vapor |

A lighting baseline stores **source position and motivation**, not just “cinematic lighting.” Cross-shot continuity compares source direction, quality, color, time, and weather.

### 9.2 Mood-to-recipe catalog

Use a mood selector with energy `very_low → very_high`, valence `bleak → warm`, and control `restrained → chaotic`. The compiler turns selections into physical options. Never paste the whole recipe if it conflicts with the shot.

| Mood | Visual recipe | Performance recipe | Sound/rhythm recipe |
| --- | --- | --- | --- |
| Intimate | eye-level close-up, soft side key, restrained palette, shallow focus | low intensity, close eyeline, small gestures | close voice, breath, sparse sound, patient holds |
| Tender | warm soft light, gentle camera drift, open composition | listening, careful touch, delayed smile | soft room tone, slow phrasing, gentle music |
| Romantic | warm backlight, elegant movement, layered foreground | sustained eye contact, approach/retreat | lyrical score, unhurried pacing |
| Nostalgic | golden/amber anchors, soft diffusion, gentle grain | wistful pauses, looking away, small private smile | sparse melody, long tails, sound bridge |
| Melancholic | cool muted palette, static/wide framing, negative space | lowered energy, withheld gesture | rain/room tone, sparse low score, longer holds |
| Lonely | extreme wide or isolated single, large negative space, minimal fill | self-contained behavior, little eye contact | exposed ambience, little or no score |
| Serene | balanced composition, deep or soft natural light, slow movement | relaxed breath and posture | natural ambience, slow rhythm |
| Cozy | warm practicals, tactile detail, medium-wide framing | comfortable routine, small shared actions | fire/room/home sounds, gentle score |
| Whimsical | bright controlled palette, playful inserts, measured arcs | curious beats, light reactions | delicate rhythm, precise comic sound |
| Joyful | open light, open composition, energetic but readable movement | expanded gestures, genuine eye crinkles | lively ambience/music, quicker cuts |
| Triumphant | low/hero angle, rising camera, strong rim, open vista | planted stance, lifted posture | rising score, decisive cut and release |
| Hopeful | cool-to-warm transition, opening space, gentle push | tension releasing into eye contact | emerging harmony, patient rise |
| Playful | bright accents, reframing, visual reveals | tactics, teasing pauses, reactions | syncopated cues, brisk timing |
| Absurd/comic | centered or unexpectedly formal composition, precise inserts | deadpan or committed physical action | deliberate silence before payoff |
| Suspenseful | partial occlusion, slow push, long-lens observation, controlled negative space | suppressed action, delayed recognition | sparse pulse, off-screen sound, held beats |
| Tense | hard side light, compressed framing, shorter takes | stillness under pressure, clipped gestures | close breathing, rising rhythm |
| Ominous | low-key motivated pools, slow independent camera, unstable background | controlled approach, little blinking | low drone, distant unresolved sound |
| Dread | static wide or oppressive close-up, fading practicals | freeze/listen, shrinking posture | removed score, sustained room tone |
| Eerie | symmetrical stillness, slight unnatural movement, cool/desaturated palette | delayed or overly calm reaction | one wrong detail in familiar ambience |
| Terrifying | obscured subject, motivated darkness, sudden but readable reveal | startle, breath, retreat | dynamic contrast, abrupt transient used sparingly |
| Mysterious | silhouette, layered foreground, partial information | searching, withholding | unanswered sound cue, measured reveals |
| Uncanny | near-normal composition/light with one inconsistency | slightly mismatched timing or gaze | familiar sound subtly out of place |
| Tragic | restrained close-ups, soft but unsentimental light, stillness | attempted composure, delayed collapse | silence after event, minimal score |
| Despairing | low-energy composition, diminished figure, drained palette | collapsed weight, unfocused gaze | sparse low sound, long aftermath |
| Angry | hard contrast, tight framing, abrupt push or handheld | forward weight, jaw tension, sharp gesture | clipped dialogue, impacts, little decorative score |
| Chaotic | handheld, Dutch accents, layered foreground action | overlapping tactics and movement | overlapping sound, rapid cutting while preserving orientation |
| Exhilarating | wide tracking, strong environmental motion, clear speed | committed full-body action | dynamic score, wind/impact rhythm |
| Epic | extreme wide, monumental scale, slow crane/arc, strong atmosphere | readable silhouettes, deliberate stance | broad orchestration, slow build |
| Majestic/spiritual | symmetrical or upward composition, volumetric light, stillness | reverent pace, lifted attention | sustained voices/instruments, silence around reveal |
| Dreamlike | floating camera, soft transitions, luminous haze | delayed gestures, fluid attention | blurred sound boundaries, slow rhythm |
| Surreal | impossible spatial juxtaposition rendered concretely | committed normal behavior in abnormal space | transformed but synchronized sounds |
| Hypnotic | repetition, centered composition, steady tracking | repeated controlled gestures | looping rhythm, gradual variation |
| Ethereal | soft backlight, airy negative space, weightless motion | light contact, slow reactions | high sustained textures, sparse transients |
| Detached/clinical | symmetrical composition, cool white light, locked camera | minimal display, procedural behavior | flat room tone, regular mechanical sound |
| Noir | hard venetian/side light, smoke/rain texture, silhouette | concealment, guarded eyeline | sparse jazz-like texture only if stylistically intended, city night |
| Gritty/raw | available light, handheld close coverage, imperfect foreground | urgent physical action, unpolished reactions | location sound, limited score, immediate cuts |
| Glamorous | polished highlights, controlled camera, elegant wardrobe detail | poised posture, deliberate reveal | refined pulse, clean transitions |
| Claustrophobic | tight dirty frame, foreground obstruction, oppressive practical | restricted movement, shallow breath | close room tone, breathing, little reverb |
| Agoraphobic | vast empty wide, exposed figure, hard ambient light | hesitation before crossing open space | wind and distant sound, exposed silence |
| Awkward | static two-shot, uncomfortable negative space | missed eye contact, aborted gestures | unfinished lines, long silence |
| Cathartic | movement from tight/dark to open/warm, gentle release | tension leaves body, honest eye contact | resolved harmony, breath, space after climax |
| Bittersweet | warm/cool mixed palette, close two-shot then wide separation | smile with residual tension | tender cue that does not fully resolve |

Add custom moods as data: `label + energy + valence + visual rules + performance rules + sound rules`, never as an opaque prompt snippet alone.

## 10. Acting and performance direction

### 10.1 Performance contract fields

A complete performance brief answers:

1. **Who is the character now?** Approved identity, relationship, physical/vocal baseline.
2. **What do they want in this shot?** Immediate playable objective.
3. **What prevents it?** Person, object, self, environment, time.
4. **What tactic do they use?** One playable action verb.
5. **What is unspoken?** Subtext expressed through behavior, not narration.
6. **What changes?** Emotional/relationship/state turn and the precise trigger.
7. **How does the body play it?** Posture, weight, gesture, eyeline, distance, tempo, contact, breathing.
8. **How does the voice play it?** Timbre, pace, volume, cadence, pause, articulation, language.
9. **How do they listen?** Attention, reaction delay, interruption, silence, changing gaze.
10. **Where do they end?** Pose, position, prop, eyeline, emotion, mouth state, and continuity handoff.

### 10.2 Playable objectives and action verbs

Use objectives such as **gain admission, hide the letter, make her stay, extract a confession, protect the child, delay departure, regain control, test loyalty, obtain forgiveness, provoke a mistake, comfort without revealing the truth**.

Use playable action verbs:

- approach, withdraw, block, evade, pursue, escape, steady, protect, guard;
- persuade, reassure, comfort, soothe, encourage, welcome, flatter;
- conceal, deflect, evade, distract, mislead, deny, omit, disguise;
- probe, question, test, challenge, accuse, corner, interrogate, expose;
- provoke, tease, taunt, threaten, warn, intimidate, dominate;
- plead, beg, surrender, yield, apologize, confess, admit, reveal;
- resist, refuse, dismiss, interrupt, confront, retaliate;
- reassure, reconcile, forgive, embrace, celebrate, mourn, remember.

Avoid unplayable instructions such as “be more emotional,” “act cinematic,” or “show inner beauty.” Convert them into an action, expression, or timing change.

### 10.3 Emotional arc and intensity

- Select `start_emotion`, `trigger`, `end_emotion`, `intensity 1–5`, and `expression style`.
- **1 — suppressed:** held in body/voice; tiny eye/jaw/hand signals.
- **2 — restrained:** readable to a close observer; little display.
- **3 — natural:** clear everyday expression and gesture.
- **4 — heightened:** expanded movement, stronger vocal dynamic, theatrical readability.
- **5 — explosive/stylized:** large emotional or animated expression, used deliberately and briefly.

Useful emotional transitions:

- guarded → trusting; composed → shaken; hopeful → defeated;
- irritated → amused; suspicious → convinced; afraid → determined;
- angry → ashamed; grieving → grateful; confused → recognizing;
- defensive → honest; controlling → surrendering; lonely → seen;
- confident → doubtful; relieved → alarmed; restrained → joyful.

### 10.4 Physical acting options

| Axis | Options |
| --- | --- |
| Posture | upright, collapsed, guarded, open, forward-leaning, withdrawn, off-balance, grounded |
| Weight | planted, shifting, light, heavy, suspended, braced, yielding |
| Breath | relaxed, held, shallow, shaky, sudden inhale, long exhale, breath before speech |
| Eyes | sustained contact, avoidance, glance, eyeline shift, blink, eye dart, unfocused gaze, direct address |
| Face | brow tension/release, jaw clench/release, lip press, restrained smile, eye crinkle, micro-expression |
| Hands | still, clasped, fidgeting, protective grip, aborted gesture, precise object contact, open palms |
| Gesture | small, broad, rhythmic, incomplete, mirrored, involuntary, ceremonial |
| Space | intimate distance, conversational distance, social distance, approach, retreat, circling, barrier between people |
| Movement | stillness, hesitant step, measured walk, hurried walk, stop-start, turn away, turn back, sudden startle |
| Listening | attentive, distracted, interrupting, delayed reaction, looking at speaker's hands/object rather than eyes |
| Secondary action | fabric/hair movement, handling prop, breath vapor, weather response, environmental contact |
| End state | settled, frozen, turned away, exiting, hand released, object surrendered, renewed eye contact |

### 10.5 Secondary movement and naturalism

Secondary movement is the physical response around the primary action. It makes a generated shot feel weighted and inhabited when it is **caused, delayed, material-specific, and allowed to settle**. It is not continuous random motion.

#### Motion layers

| Layer | Dramatic job | Examples |
| --- | --- | --- |
| Primary action | The event the audience must read | Mara lowers her bag and decides to stay. |
| Secondary action | The body, material, prop, or environment responding | Bag handles swing, coat settles, fingers release, paper bends. |
| Micro-performance | Small signs of life, thought, and listening | Breath, delayed blink, eye shift, jaw release, grip adjustment. |
| Stillness | The frame in which the meaning lands | Mara stops and holds eye contact after the bag settles. |

The primary action must remain dominant. If secondary motion competes with the story beat, reduce or remove it.

#### Secondary-motion option groups

- **Body response:** anticipation, balance, planted foot, weight shift, recoil, shoulder settle, recovery after stopping.
- **Follow-through:** hair, sleeves, coat, scarf, straps, loose accessories, held objects, overlapping motion.
- **Hand and contact behavior:** grip tightening, pressure, object compression, release, small adjustment, weighted placement.
- **Micro-expression:** breath, blink, eye dart, delayed reaction, jaw tension/release, restrained smile, gaze change.
- **Listening behavior:** interrupted gesture, attention landing, delayed response, looking at the object before the person.
- **Material response:** heavy cloth settling quickly, light fabric trailing, wet fabric hanging heavily, paper bending, cup rotating slightly.
- **Environmental response:** curtains after a door opens, dust after footsteps, puddle ripples, steam displacement, chair movement, foliage after contact.
- **Camera response:** small motivated reframe or settling only; never use random handheld motion as a realism shortcut.
- **Sound response:** cloth rustle, grip/contact sound, object settling, breath, environmental reaction synchronized with the visible event.

#### Timing model

Compile secondary motion as a physical sequence:

```text
Intention → anticipation → primary action → delayed response → settling → meaningful stillness
```

Example:

> Mara looks at the bag, tightens her fingers around the handles, and lowers it to the floor. The handles swing once after the bag lands. Her coat settles against her legs, and she releases her fingers slowly. She then remains still and looks at her brother.

Do not assign every response the same start time. A small delay and a stable end state usually communicate more weight than additional movement.

#### Secondary-motion intensity

| Setting | Behavior | Recommended use |
| --- | --- | --- |
| 0 — Controlled | No added secondary direction; keep only explicit story motion | Exact choreography, minimal compositions, difficult continuity shots |
| 1 — Subtle | Breath, small settling, occasional eye/hand behavior | Restrained drama, close dialogue, listening shots |
| 2 — Natural | One body response plus one material/environment response | General live action and ordinary movement |
| 3 — Expressive | Clear follow-through and broader gesture/secondary action | Stylized 3D, anime, physical comedy, heightened action |

Default to **1 for restrained drama** and **2 for general live action**. Limit each beat to one or two meaningful secondary responses; add more only after a take proves they remain readable.

#### Story Builder and compiler fields

Add these optional fields to beats and shot performance contracts:

```yaml
secondary_motion:
  intensity: 1
  body: Her shoulders settle after she stops.
  follow_through: Her coat settles against her legs.
  contact: Bag handles swing once after the weighted landing.
  environment: Curtain fabric moves slightly after the door closes.
  delay: Responses settle after the primary action.
  end_state: All secondary motion stops while she holds eye contact.
micro_performance:
  - One quiet breath.
  - A delayed blink and small jaw release.
```

Rules:

- The compiler writes concrete physical responses in playback order, not `realistic natural secondary movement`.
- The response must have a visible cause and must not change locked prop positions, eyelines, wardrobe, or continuity.
- The prompt includes stillness/end state so the model does not invent continuing motion.
- Sound cues follow the visible contacts and material responses; do not add generic foley unrelated to the picture.
- Motion-style settings scale the same intention across live action and animation without turning live action into caricature.
- Storyboard images show the readable pose/material state, while timed secondary behavior remains in the beat metadata and video prompt.
- Blender receives these as animator notes; greybox mannequins are not expected to simulate cloth, facial, or material realism.

#### Naturalistic prompt pattern

```text
[Primary framing and action]. [Contact and weight]. [One delayed material or
body response]. [One small listening or facial behavior]. [End stillness].
[Matching contact, cloth, breath, and room sounds.]
```

Avoid piling on `natural movement`, `realistic physics`, `lifelike`, or `subtle cinematic realism` without describing what actually moves and when it stops.

#### Review and benchmark additions

Add a fixed secondary-motion benchmark: putting down a bag, placing paper on a table, stopping after a walk, listening during a line, and opening/closing a door near fabric.

Review actual takes for:

- primary-action readability;
- visible cause and plausible order;
- weight and contact;
- delayed follow-through and settling;
- material-appropriate response;
- natural listening and reaction delay;
- repetitive blinking/nodding/gestures;
- unnecessary camera or environmental motion;
- meaningful stillness;
- continuity, identity, and synchronized contact sounds.

Classify failures as **missing response**, **simultaneous/robotic response**, **over-motion**, **wrong material**, **broken contact**, **continuity drift**, or **sound mismatch**. Retry by simplifying motion or using a reference, not by appending more realism adjectives.

### 10.6 Vocal and dialogue options

- **Pace:** whisper-slow, slow, measured, conversational, brisk, urgent, accelerating, halting.
- **Volume/intensity:** whisper, hushed, low, conversational, projected, shouted; do not equate intensity only with loudness.
- **Tone:** warm, breathy, husky, clear, bright, flat, clipped, nasal, resonant, trembling, firm, fragile.
- **Cadence:** evenly measured, descending finality, rising uncertainty, deliberate pauses, interrupted, overlapping, staccato, lyrical.
- **Behavior:** breath before line, laugh under words, voice catches, controlled whisper, forced calm, trailing off, sudden stop.
- **Language:** preserve the exact source words and language inside `<d>`. Do not “improve” them during prompt compilation.
- **Voiceover:** stable narrator ID, visible lips closed, separate audience-only narration from diegetic speech.
- **Group speech:** stable compound speaker IDs and clear simultaneous versus alternating lines.
- **External voice line:** dialogue delivery is constrained by the actual recording; visual performance should follow its timing rather than inventing a contradictory delivery.

### 10.7 Performance styles

Naturalistic, restrained, deadpan, presentational, theatrical, heightened melodrama, documentary/non-performer, physical comedy, slapstick, stylized 3D, anime/2D, motion-capture realism, musical performance. Each style changes the scale—not the truth—of objective, action, and reaction.

### 10.8 Reusable performance templates

| Template | Required beats |
| --- | --- |
| Silent reaction | Incoming off-screen event → attention lands → delay → micro-expression/body response → held end state. |
| Confession | Avoidance → attempted deflection → trigger → exact admission → silence/listener reaction. |
| Confrontation | Established distance → challenge → tactical response → escalation or refusal → new power positions. |
| Reconciliation | Guarded distance → listening → playable apology/admission → response → cautious approach or release. |
| Farewell | Practical task masks emotion → almost-leaving → final look/gesture → exit or decision to stay → aftermath. |
| Realization | Neutral action → small clue → attention stops → recognition → choice or concealment. |
| Grief | Routine action → memory trigger → attempted composure → physical breach → quiet recovery or unresolved hold. |
| Fear | Ordinary ambience → anomaly → freeze/listen → controlled retreat or investigation → startle/resolve. |
| Anger | Boundary crossed → controlled warning → ignored warning → sharp action/words → consequence. |
| Comedy misunderstanding | Character A acts on wrong assumption → B's incomplete reaction → escalation → reveal → deadpan/physical payoff. |
| Entrance | Space before person → first silhouette/detail → room reaction → entrance action → changed composition/power. |
| Intimacy | Shared task → listening and small gestures → eye contact → approach/hesitation → honest response. |
| Action choreography | Clear start positions → anticipation → one main move → contact/reaction → settle/handoff; split complex choreography. |
| Interview/documentary | Neutral question/listening → spontaneous answer → pause or follow-up → authentic reaction; preserve natural eyeline. |

## 11. Genre, scene, and coverage template library

### 11.1 Genre is a bundle of choices

Provide configurable presets for drama, comedy, romance, thriller, mystery, crime, noir, horror, action, adventure, science fiction, fantasy, western, historical, war, family, sports, musical, documentary, mockumentary, experimental, and animation.

A genre preset defines:

- typical scene objectives and conflict patterns;
- framing/composition and camera-energy ranges;
- lighting/palette/texture defaults;
- performance scale and dialogue rhythm;
- coverage and transition preferences;
- sound/music approach;
- prohibited lazy shortcuts and review criteria.

It must never simply prepend `cinematic, masterpiece, 8k` or imitate a living creator's name. Translate style references into physical choices as the existing lookbook does.

### 11.2 Existing coverage plans to keep

Keep Slate's full coverage, dialogue coverage, motion coverage, extreme action, establishing sequence, surveillance, entrance, parallel action, dance, angle coverage, orbit, and story-beats plans. Normalize their slots into the extended Shot Contract and mark which pairs must match lens, light, eyeline, and screen direction.

### 11.3 Additional coverage templates

| Template | Minimum shot slots and purpose |
| --- | --- |
| Walk and talk | Wide geography → tracking two-shot → favored single → listener reaction → destination/end-state shot. |
| Phone call | Speaker A environment → A single → object/screen detail if story-critical → Speaker B environment → B single → simultaneous consequence. |
| Interrogation | Room master → balanced two-shot → questioner single → subject single → evidence insert → power-shift close-up → aftermath wide. |
| Confession | Listener included master → confessor single → listener reaction → relevant object/memory insert → changed two-shot. |
| Argument | Neutral master → alternating singles → matched OTS pair → escalation detail → separation/reunion shot → silent aftermath. |
| Intimacy | Shared-space two-shot → alternating listening close-ups → hands/detail → honest reaction → new distance. |
| Reveal | Prior composition → clue insert → attention/reaction → revealed subject/space → consequence. |
| Chase | Geography → lead tracking → follow → side travel → obstacle/detail → pursuer shot → convergence/escape. |
| Fight/action | Geography/master → anticipation → impact detail → reaction → tactical reposition → result; split complex exchanges. |
| Vehicle | Exterior geography → interior driver → passenger/reaction → controls/mirror detail → POV road → arrival/departure. |
| Crowd/ceremony | Venue master → principal figure → key participants → crowd reactions → ritual/detail → changed group composition. |
| Courtroom/public speaking | Room master → speaker → questioner/opponent → judge/authority → listener reactions → decisive response. |
| Horror suspense | Safe geography → ordinary detail → anomaly → listener/freeze → obstructed search → reveal or withheld reveal → aftermath. |
| Comedy misunderstanding | Baseline master → mistaken action → truthful detail audience sees → incomplete reaction → escalation → reveal/payoff. |
| Montage | Time/place anchor → process details → changing states → reaction counterpoint → time marker → final transformed state. |
| Flashback/memory | Present-day trigger → sensory detail → past establishing → essential memory action → returning detail → present reaction. |
| Dream/surreal | Familiar baseline → one concrete anomaly → altered spatial behavior → committed performance → return or escalation. |
| Musical performance | Full-body master → moving medium → instrument/hands/feet detail → audience reaction → climactic wide. |
| Product commercial | Product hero → material/details → human need → use/action → benefit demonstration → brand/end frame. |
| Food/craft process | Workspace → ingredients/tools → hands/process detail → transformation → sensory close-up → person/result. |
| Sports | Venue → athlete readiness → full-body action → contact/impact detail → opponent → result/reaction. |
| Disaster/large event | Geography before → first sign → human response → escalating details → scale shot → aftermath. |
| News/interview | Establishing → interviewer/listener → guest single → relevant B-roll → follow-up reaction → closing context. |
| Social vertical hook | Immediate action/result → context in one shot → key detail → human reaction → payoff/CTA-safe negative space. |

Each template stores required slots, optional slots, matched-shot relationships, continuity requirements, and an editor assembly suggestion. A user can delete or reorder slots and save a custom version.

### 11.4 Transition options

Hard cut, match on action, eyeline cut, reaction cut, insert/cutaway, smash cut, crosscut/parallel action, J-cut, L-cut, sound bridge, dialogue continuation, graphic match, match dissolve, cross-dissolve, fade in/out, fade through black/white, wipe, whip-pan transition, morph, time-lapse, montage, flashback frame, dream transition, direct address break.

For production reliability, default to separate generated shots with editorial transitions. H3's explicit cut language is available when a single generated multi-shot result is creatively useful; later cut times must be valid and strictly increasing.

## 12. Required production templates

These are product requirements and copy-ready source formats. IDs and revision fields are mandatory in the application even when omitted from a quick manual note.

### 12.1 Film brief / creative north star

```markdown
# [WORKING TITLE]
- Format: [short / feature / series / documentary / commercial / music video]
- Runtime and delivery shapes: [minutes; 16:9 / 9:16 / other]
- Audience: [who should feel what?]
- What-if / premise: [one sentence]
- Theme as a question: [not a moral answer]
- Protagonist want / need / contradiction: [three lines]
- Emotional promise: [start feeling → destination feeling]
- Visual north star: [5 concrete image/light/texture anchors]
- Performance north star: [scale, rhythm, behavior]
- Sound north star: [3 sonic anchors and music philosophy]
- Non-negotiables: [identity, content, plot, brand, cultural, legal]
- Open creative risks: [uncertain items to test cheaply]
- Approvals: story [ ] design [ ] storyboard [ ] picture [ ] sound [ ] delivery [ ]
```

### 12.2 Scene contract

```markdown
## Scene [ID / heading / revision]
- POV character:
- Immediate objective:
- Opposition/obstacle:
- Stakes if nothing changes:
- Entering emotional/relationship state:
- Inciting event:
- Tactics and escalation:
- Turn / new information:
- Exit emotional/relationship state:
- Setup planted / payoff completed:
- Required audience information:
- Location, time, weather, and light baseline:
- Cast, props, wardrobe, VFX, animals, vehicles:
- Incoming continuity:
- Outgoing continuity:
- Runtime target and breathing points:
- Intentional rule breaks:
- Approval and notes:
```

### 12.3 Character and performance bible

```markdown
## [CHARACTER / revision]
- Story function / want / need / flaw:
- Contradiction and secret:
- Relationships and behavior changes by person:
- Identity anchors: [face, hair, body, age range, distinguishing features]
- Wardrobe states by act/scene:
- Signature props and their ownership/state:
- Physical baseline: [posture, gait, tempo, gesture, personal space]
- Vocal baseline: [timbre, pace, cadence, accent/language, volume]
- Default listening behavior:
- Emotional range and suppression style:
- Playable tactics they favor:
- Behavior that would become caricature:
- Approved face/body/outfit/expression references:
- H3 subject ID / speaker ID / LoRA or RefMod / voice ID:
- Continuity history and current state:
```

### 12.4 Location and production-design bible

```markdown
## [LOCATION / revision]
- Story purpose and emotional meaning:
- Geography and floor plan:
- Entrances/exits and action axis:
- Fixed landmarks and their positions:
- Windows/practicals/motivated light direction:
- Materials, palette, set dressing, texture:
- Hero props and storage positions:
- Day/night/weather/look variants:
- Approved wide and reverse views:
- Areas not yet designed (do not invent inconsistently):
- Blender/reference asset IDs and revisions:
```

### 12.5 Standard shot list / filming manifest

Required application columns:

| Group | Fields |
| --- | --- |
| Identity | act, scene, shot, revision, coverage slot, approval state |
| Story | purpose, POV, objective, obstacle, reveal, turn, emotion, required information |
| Time | seconds, frames, fps, handles, timed beats, dialogue duration |
| Camera | size, design, angle, orientation, perspective, lens, focus, composition, movement, amplitude, speed, rig, motivation |
| Performance | action verb, subtext, intensity, physical/face/voice behavior, listening, end state |
| Visuals | location, cast, wardrobe, props, light, palette, atmosphere, style, VFX |
| Continuity | incoming state, outgoing state, axis, eyeline, screen side, matched shot, exceptions |
| References | every Subject/Picture/Video/Audio label, role, file, retention, priority, crop/trim |
| Sound | speaker IDs, exact dialogue, voice line, ambience, foley, diegetic music, score |
| Execution | engine, mode, seed, preset, estimated time/cost, actual cost, attempt, status |
| Review | selected take, issues, fixes, final approval, edit destination |

### 12.6 Storyboard panel

```markdown
### [SHOT ID / duration / coverage slot]
- Panel image / sketch revision:
- Opening composition and landmarks:
- Character position, facing, eyeline, and pose:
- Camera and motivation:
- Action/expression change:
- Dialogue and audio:
- End composition and match to next panel:
- Reference and continuity warnings:
- Director approval:
```

### 12.7 Reference manifest

```yaml
references:
  - label: Subject_1
    source: mara_face_v4.png
    kind: image
    role: identity
    target: Mara
    retention: fully_preserved
    priority: 100
    preserve: [face, hair, age, freckles]
    free: [pose, camera, light]
    source_revision: 4
    consent_or_license: release-014
  - label: Video_1
    source: blocking_take_v2.mp4
    kind: video
    role: camera_and_blocking
    retention: partially_preserved
    preserve: [camera_path, timing, actor_positions]
    exclude_from_look: true
```

### 12.8 Continuity log

```yaml
scene: SC03
shots:
  - id: SC03_SH06
    end_state:
      Mara: { position: door_left, facing: screen_right, emotion: defensive }
      bag: { owner: Mara, hand: right, state: packed_closed }
      light: { key: window_left, time: evening, weather: rain }
      audio: { line_ends: complete, ambience: continuous }
  - id: SC03_SH07
    incoming_matches: SC03_SH06.end_state
    intentional_changes: []
    outgoing_state: "Bag on floor by Mara's left foot; axis and eyeline unchanged."
```

### 12.9 Shoot-day / virtual call sheet

```markdown
# Shoot day [N / date / production revision]
- Deliverable goal and approval owner:
- Scenes/setups in order:
- Shots planned / estimated generation hours / cost cap:
- Required character/location/prop/wardrobe revisions:
- Required voice lines and sound references:
- Lighting/weather/screen-direction continuity:
- Models, LoRAs, RefMods, node packs, and cloud target:
- Storyboard-approved shots only:
- Known risks and fallback shots:
- Review/dailies time and participants:
- Actual completed / selected / failed / carried over:
- Spend and reshoot reasons:
```

### 12.10 Take review and dailies note

```markdown
## [SHOT / take / engine / seed / prompt revision]
- Verdict: select / select with fixes / retake / hold
- What works and must survive:
- Identity/wardrobe/prop/reference fidelity:
- Performance objective, action, emotion, listening:
- Camera/framing/focus/movement:
- Action order, contact, anatomy, timing:
- Spatial and continuity fit with adjacent selects:
- Dialogue accuracy, lip sync, voice, intelligibility:
- Ambience/SFX/music:
- Issues with time intervals:
- Fix: trim / clean stretch / prompt / reference / split / ADR / edit / regenerate / alternate model
- Exact one-variable change for next attempt:
- Reviewer and approval:
```

### 12.11 Sound cue sheet

| Timecode | Scene/shot | Type | Source/revision | Speaker/action | Placement/trim | Volume/fades | Status/note |
| --- | --- | --- | --- | --- | --- | --- | --- |
| [in–out] | [ID] | Dialogue / ADR / foley / ambience / diegetic / score | [ID] | [event] | [frames] | [values] | [state] |

Every film needs dialogue/ADR coverage, room tone, necessary foley, ambience, music decisions, silence decisions, intelligibility review, mix revision, and final loudness check.

### 12.12 Final creative and technical QC

```markdown
# Final QC [film / revision / delivery profile]
Creative:
- [ ] Story turn and ending read without explanation.
- [ ] Character identity, performance, and relationships remain coherent.
- [ ] Scene/cut purpose, spatial orientation, pacing, and setups/payoffs work.
- [ ] Look, light, wardrobe, props, and time/weather continuity are intentional.
- [ ] Dialogue, silence, sound perspective, music, and emotional rhythm serve the cut.
Technical:
- [ ] No missing/offline media, black frames, storyboard labels, placeholders, or accidental text.
- [ ] Resolution, aspect, fps, duration, codecs, audio channels, and loudness match profile.
- [ ] No unintended clipping, frozen frames, flash risk, corrupted frames, or severe artifacts.
- [ ] Captions, titles, credits, names, and visible text are correct.
- [ ] Rights/consent/provenance manifest is complete.
- [ ] Master, review copy, textless version, stems, checksums, and archive verified.
Approvals: director [ ] editor [ ] sound [ ] producer [ ] delivery [ ]
```

## 13. H3 prompt templates for the compiler

These are schemas, not invitations to fill every field with adjectives. Remove unused optional detail while preserving required official sections.

### 13.1 T2VA

```text
integrated_multimodal_description: [Shot 1] [Style and initial composition]. [Subject, appearance, position, environment, lighting]. [Primary camera motion with meaningful amplitude and speed]. [Ordered visible action and performance]. [Speaker ID and delivery] says: <d>[Language] [EXACT LINE]</d>. [End state]. [Shot 2 only when intentionally required] At 00:SS.mmm, the camera cuts to [new information and distinct setup]...

overall_soundscape: [Ambience, physical action sounds, and non-verbal human sound in 1–4 sentences.]

non_diegetic_music: [Instrumentation, tempo, rhythm, dynamics in 1–3 sentences, or N/A.]
```

### 13.2 I2VA

```text
For the target video, at 0.00 seconds into the target video, <Picture 1> (from [Shot 1]) is fully referenced.

integrated_multimodal_description: [Shot 1] [Style from Picture 1]. [Only necessary identity/composition/location anchors]. [Action onset from the image]. [Continuous physical and camera development]. [Reaction/result and end state].

overall_soundscape: [Layered sound developing from the scene.]
non_diegetic_music: [Score behavior or N/A.]
```

### 13.3 FL2VA

```text
How the reference pictures align with the target video — Picture 1 (from Shot 1) aligns with the 0.00-second mark of the target video; Picture 2 (from Shot 1) aligns with the S.SS-second mark of the target video.

integrated_multimodal_description: [Shot 1] [Opening state from Picture 1]. [Observable intermediate changes in subject, props, pose, camera, and lighting]. [Differences progressively narrow]. [Exact final state and composition established by Picture 2].

overall_soundscape: [Sounds for each physical transition.]
non_diegetic_music: [Score development or N/A.]
```

### 13.4 L2VA

```text
How the reference pictures align with the target video — <Picture 1> (from [Shot 1]) aligns with the S.SS-second mark of the target video.

integrated_multimodal_description: [Shot 1] [Plausible earlier state]. [Ordered actions and camera changes that can produce the supplied image]. [Gradual convergence]. [Final frame lands on Picture 1's subject state, positions, light, and composition].

overall_soundscape: [Action sounds and ambience converging toward the ending.]
non_diegetic_music: [Score behavior or N/A.]
```

### 13.5 Ref2VA

```text
subject_definitions:
<Subject 1> is [identity/environment/prop] in <Picture 1>, preserving [specific features].
<Picture 2> is [first/last/keyframe/storyboard role] for [shot].
<Video 1> is [camera/blocking reference, editing source, or continuation source].
<Audio 1> is [exact copied line / voice timbre / score / ambience] for [target].

summary:
[reference generation / keyframe completion / video editing / video continuation / audio reuse / audio reference] [Target and main reference relationships, using only defined labels.]

retention_analysis:
<Subject 1> (appears in [Shot 1]): fully_preserved - [precise retained characteristics].
<Video 1> (camera movement and blocking): partially_preserved - [camera/path/timing retained; look excluded].
<Audio 1>: fully_copy - [where the exact signal is reused].

detailed_description:
[Style in one or two concrete sentences.]
[Shot 1] [Composition, referenced subjects, positions, environment, light]. [Action/performance and camera in playback order]. <Subject 1> (S1) says: <d>[Language] [EXACT LINE]</d>. [Reference labels at their actual point of effect]. [End state].

overall_soundscape:
[Ambience/physical sound, including any copied or referenced ambience role.]

non_diegetic_music:
[Instrumentation, tempo, dynamics, and any score reuse/reference, or N/A.]
```

### 13.6 Voiceover rule

```text
The narrator (S1) says in an off-screen voiceover: <d>[English] EXACT WORDS.</d> while the visible character's lips remain completely closed. The visible character [actual listening/physical behavior].
```

### 13.7 One-shot cinematic example

```text
integrated_multimodal_description: [Shot 1] Live-action, a medium close-up at eye level frames Mara beside an apartment window at dusk. Soft window light comes from camera left, with low warm room bounce and a weak cool edge from the hallway. The camera pushes in with small amplitude at slow speed as Mara lowers a packed bag from her right hand to the floor. She listens until her brother finishes, looks directly at him, releases her jaw, and takes one quiet breath. Mara, with a low, warm, measured voice (S1), says: <d>[English] I am home.</d> She remains still with both feet planted and her hand resting beside the bag.

overall_soundscape: Quiet room tone and distant evening traffic continue underneath. The bag handles rustle, the bag settles softly on the floor, and Mara exhales once before speaking.

non_diegetic_music: N/A
```

The example works because mood, acting, camera, sound, and end state agree. The adjective “bittersweet” is unnecessary.

## 14. Review and evaluation system

### 14.1 Review levels

1. **Preflight:** schema, references, timing, cost, missing assets, overloaded beats, continuity, and unsupported controls.
2. **Take:** actual motion, identity, contact, action order, performance, camera, dialogue, and sound against the contract.
3. **Join:** actual incoming/outgoing clips for match action, screen direction, light, sound, emotion, and pace.
4. **Scene:** coverage sufficiency, dramatic turn, information, rhythm, and sound design.
5. **Film:** character/story/look arcs, emotional pacing, repetition, setup/payoff, and ending.
6. **Delivery:** creative and technical QC with signed approvals.

### 14.2 Reviewer honesty

- Six sampled frames cannot prove motion quality, lip sync, or audio sync. Use full-motion playback, denser targeted sampling, waveform/transcript/timing tools, or label the uncertainty.
- Do not claim identity matches an unseen reference. Supply the reference to the reviewer or limit the claim to consistency between observed frames.
- Do not certify audio the reviewer cannot hear.
- Distinguish an unmet instruction from a newly desired change.
- A high technical score does not override a weak performance or wrong dramatic choice.
- Human selection remains the final creative judgment.

### 14.3 Benchmark and template-evidence suite

Create a small fixed benchmark before expanding the catalog:

- static dialogue close-up with micro-expression;
- two-person matched OTS dialogue;
- full-body walk with start/end states;
- hand/prop interaction;
- first-frame motion path and first+last-frame interpolation;
- arc/orbit with spatial landmarks;
- action beat with contact and reaction;
- voiceover with closed visible mouth;
- reference-video blocking with look replacement;
- stylized animation anticipation/follow-through;
- sound-only ambience and score behavior;
- deliberate continuity break that should be caught.

For every template/model/mode, record pass rate, common failure, recommended fallback, cost, time, and reviewer uncertainty. Promote options from **Experimental → Validated → Recommended** only from these results and reviewed examples.

## 15. Product surfaces to build

### 15.1 Director Workspace

- **North Star:** premise, theme, emotional destination, look/sound/performance rules.
- **Story:** acts, scenes, arcs, revisions, setup/payoff, locks.
- **Design:** character, location, wardrobe, props, references, approvals.
- **Scene:** scene contract, coverage, continuity, staging, animatic.
- **Shot:** contract, beats, camera, performance, references, H3 preview, preflight.
- **Production:** schedule, call sheet, queue, cost, takes, dailies, reshoots.
- **Post:** edit, joins, grade, sound, titles, credits, QC.
- **Delivery:** profiles, versions, rights, archive.

Use progressive disclosure: a beginner sees purpose/action/camera/reference; an expert opens the full contract. Both edit the same data.

### 15.2 Creative option browser

- Categories: shot, angle, movement, lens, focus, composition, lighting, mood, acting, genre, coverage, transition, sound.
- Every option has a visual example where practical, plain-language purpose, prompt phrase, compatibility, and validation status.
- Filters: live action/animation, dialogue/action/silent, H3/Seedance/other, mood/energy, model-validated only.
- “Apply” updates structured fields; it does not blindly append text.
- Custom presets store field values, exclusions, references, and reviewer notes.
- Presets are versioned and exportable/importable with safe schema validation.

### 15.3 Prompt Workbench

Side-by-side display:

1. director's contract;
2. selected references and retention roles;
3. compiled H3 prompt;
4. warnings and unsupported controls;
5. previous compiled prompt and diff;
6. estimated duration/cost and reference budget;
7. resulting takes and review evidence.

Actions: Compile, Verbatim, Pin field, Compare version, Test one variable, Save as template, Send for approval, Render.

## 16. Story Builder module — professional story, shot, and beat editing

### 16.1 Product definition

**Story Builder is the single workspace where a generated story becomes an approved, filmable plan.** It covers the complete creative chain:

```text
Concept → outline → screenplay → scene contracts → shot coverage → timed beats
       → continuity/references → compiled prompt preview → storyboard approval
```

It is not a chat window with a document beside it. It is a structured editing surface in which every generated sentence, scene, shot, and beat remains directly editable, reversible, and connected to downstream artifacts.

The workspace must serve two equally valid modes:

- **Assisted:** the writer generates a draft; the director selects, edits, reorders, splits, regenerates, and approves change sets.
- **Manual/Director:** the director starts empty or imports a screenplay and uses exactly the same editor without obligatory AI steps.

The generated draft is a starting revision, never the locked truth. The director can edit at any level without being forced to return to a wizard or regenerate an entire scene.

### 16.2 Current UI baseline and concrete gaps

| Existing implementation | What works now | Gap Story Builder must close |
| --- | --- | --- |
| `StoryRefine.jsx` | Scene rail, scene/shot editing, add/remove/move, inline prompts, prompt rework, and shared updates with the main window. | It is words-only and separate from beat editing, shot visualization, scene-level structure, robust revision history, and a unified preview. |
| `Projects.jsx` board and `FilmBoard.jsx` | Panels/Table/Lines views, large-film filtering, inline shot edits, coverage, grammar, and production status. | Wizard and production concerns surround the writing surface; no dedicated scene/shot/beat workspace or full inspector. |
| `Projects.jsx` `ShotDrawer` | Shot fields, staging, prompt tools, voice lines, planner brief, and planner diff approval. | Direction is summarized rather than fully editable; beats are edited elsewhere; the modal is not a persistent professional workspace. |
| `Create.jsx` Timeline | Up to five beats with start/end, action, camera, dialogue, expression, lighting, sound, framing, eyeline, and motion tags. | It is a vertical form, not a time ruler: no drag/trim/split/ripple/track view, waveform, playhead mapping, beat IDs, or visual load/timing overview. |
| `planner.js` and `contract.js` | Structured contract proposals, frozen fields, validation, and change diffs. | Proposals are limited to a shot plan and accept-all/dismiss flow; there is no general AI change-set editor across story/scenes/shots/beats. |
| `StoryExplorer.jsx` | Navigator, concept/synopsis/outline/screenplay tabs, assistant, story timeline, scene list, character presence, and footage playback. | Mostly exploration rather than full structural editing; the assistant returns text rather than validated document changes. |
| `StoryMap.jsx` | Zoomable mind map and navigation. | Spatial node movement is not story reordering; it cannot be the primary manuscript or beat editor. |
| `productions.js` | Atomic JSON writes, `editScene`, `editShot`, prompt history, stale flags, planner support, and shared change events. | Needs expected-revision transactions, general undo/redo, structured split/merge/duplicate operations, beat IDs, and conflict-safe drafts. |
| `screenplay.js` | Script parsing and scene extraction exist. | Screenplay text and the structured scene/shot graph need explicit synchronization and conflict handling rather than competing sources of truth. |

**Key design conclusion:** do not replace these views with a fourth incompatible editor. Make Story Builder the professional shell over the same Productions service, then route Story Refine, board drawers, and Create's Timeline to the shared shot/beat components and transactions.

### 16.3 Workspace principles

- **Direct manipulation:** click text to edit; drag to reorder; drag beat edges to trim; click the ruler to move the playhead; use keyboard equivalents for every pointer action.
- **Selection drives context:** the navigator, center canvas, inspector, timeline, and preview always refer to the same act/scene/shot/beat path.
- **No hidden mutation:** AI output, template application, duration scaling, and screenplay reparse produce a reviewable change set before committing.
- **Field-level locks:** approved identity, dialogue, action, camera, performance, and continuity choices survive AI and bulk operations.
- **Progressive disclosure:** basic fields stay visible; advanced contract, reference, prompt, and engine details live in inspector tabs.
- **Safe persistence:** every edit is undoable, autosaved through a validated transaction, and protected against another window silently overwriting it.
- **Honest stale states:** changes show what they invalidate—prompt, sketch, voice, previs, takes, rough cut, or approval—without deleting those artifacts.
- **Performance by hierarchy:** virtualize long lists and render only visible scenes/shots; a feature film must not mount thousands of editors at once.

### 16.4 Professional workspace layout

```text
┌──────────────────────────────────────────────────────────────────────────────────────┐
│ Story Builder / Film name     Draft r12 · Saved     Undo Redo   Review   Lock/Approve │
│ [Write] [Board] [Timeline] [Screenplay]   Search / Command     Present     Export    │
├───────────────┬───────────────────────────────────────────────┬──────────────────────┤
│ STORY         │ WORKSPACE                                     │ INSPECTOR            │
│ Search/filter │ Breadcrumb: Act 1 / Scene 3 / Shot 2          │ Story | Shot | Beat  │
│               │                                               │ Camera | Performance │
│ ▾ Act 1       │ Selected view:                                │ Continuity | Audio   │
│  ▾ Scene 1    │  • structured manuscript                      │ References | Prompt  │
│    Shot 1     │  • scene/shot board                           │ History | Review     │
│    Shot 2  ⚠  │  • screenplay                                 │                      │
│  ▸ Scene 2    │  • shot timeline                              │ Selected fields,     │
│  ▸ Scene 3    │                                               │ locks, validation,   │
│ ▾ Act 2       │                                               │ and change history   │
│               │                                               │                      │
│ + Act + Scene │                                               │ AI: Propose change   │
├───────────────┴───────────────────────────────────────────────┴──────────────────────┤
│ PREVIEW: storyboard / animatic / selected take        timecode · play · rate · mute  │
├──────────────────────────────────────────────────────────────────────────────────────┤
│ TIMELINE: Scene shots ⇄ Shot beats   24 fps · 6.00 s · snapping on · 5 beats max    │
│            0s       1s       2s       3s       4s       5s       6s                │
│ Action     [ anticipation ][ reaches for letter ][ pause / realization ]            │
│ Performance[ guarded      ][ eye shift + breath ][ restrained resolution ]          │
│ Camera     [ static MCU   ][ slow push, small amplitude                            ]  │
│ Dialogue   [             ][ “I kept it.” (S1)    ][ listening / closed mouth      ] │
│ Sound      [ rain + room tone continues                         ][ paper rustle ]    │
│ Continuity [ bag in right hand → bag on floor; eyeline and axis unchanged          ] │
└──────────────────────────────────────────────────────────────────────────────────────┘
```

Layout behavior:

- Left navigator, right inspector, and bottom timeline are resizable and collapsible; the user's layout persists per production type.
- The preview can be pinned, floated, or hidden. Editing does not require a render.
- At narrower widths, the inspector becomes a drawer and the timeline moves below the center view; no essential field becomes inaccessible.
- The top bar always shows revision, save/conflict status, selection, approval state, and one obvious next action.
- A status strip shows errors, warnings, stale downstream artifacts, and current AI activity—not toast messages alone.

### 16.5 Navigator and selection model

The hierarchy is **Film → Acts → Scenes → Shots → Beats**, with dialogue and artifacts as secondary rows rather than unrelated documents.

Navigator capabilities:

- add, duplicate, reorder, move, and remove acts/scenes/shots with explicit act-contiguity rules;
- multi-select shots for safe bulk actions: approve, lock, change coverage slot, assign character, add tag, export, or remove with confirmation;
- filters for text, act, scene, character, speaker, coverage, status, approval, stale state, missing prompt/sketch/voice/take, and unresolved review;
- saved filters such as **Needs writing**, **Needs review**, **Changed since approval**, **Ready to film**, and **Missing reaction/cutaway**;
- badges for draft, changed, warning, error, approved, locked, stale, and rendering; color is never the only indicator;
- drag reorder with keyboard alternatives **Move up/down**, **Move to act/scene**, and exact destination selection;
- stable IDs remain unchanged by reordering, renumbering, filtering, or renaming;
- virtualized tree, lazy scene contents, fold state, scroll restoration, and **Go to current shot**;
- breadcrumb and linked selection across navigator, editor, inspector, timeline, and preview.

Removing a scene or shot never deletes generated takes from the Library. The confirmation explains exactly what leaves the production and what remains.

### 16.6 Story and screenplay editing

Provide four coordinated views over one production graph:

1. **Outline:** acts and scene cards with purpose, conflict, turn, character presence, runtime, and setup/payoff.
2. **Manuscript:** structured scene-by-scene prose with headings, action, speaker, dialogue, and notes.
3. **Screenplay:** Fountain-compatible text with scene parsing and professional text conventions.
4. **Storyboard:** shots and coverage generated from the approved scene structure.

Required behavior:

- Inline editing of logline, treatment, theme, scene purpose, action, dialogue, and notes.
- Scene insertion above/below, split at cursor, merge with previous/next, duplicate, and move to act.
- Character and location completion from existing bibles without preventing new names.
- Screenplay formatting assistance for scene heading, action, character, dialogue, parenthetical, transition, and notes.
- Selection-scoped actions: rewrite, shorten, expand, clarify motivation, strengthen causality, adjust dialogue, or make a shot plan.
- **Text → structure** preview shows added/removed/changed scenes and affected shots before applying a reparse.
- **Structure → screenplay** regeneration is a new text revision with a diff, never a silent overwrite of manual prose.
- If text and structure have both changed, show a three-way state: common parent, screenplay revision, structure revision. Do not choose a winner implicitly.
- Keep imported Fountain source, generated text, and manual edits as separate revisions with provenance.
- Scene lock prevents planning/writer actions from changing it while still allowing comments and review.

The first version can use the existing structured plain-text controls and parser. Do not add a rich-text framework merely for appearance; evaluate accessibility, serialization, and dependency cost before choosing one.

### 16.7 Scene editor

The scene workspace has a compact contract header above its shot canvas:

- heading, INT/EXT, location, time, act, target runtime, and approval state;
- POV character, objective, opposition, stakes, emotional entry/exit, and scene turn;
- cast, wardrobe, props, set, light/weather baseline, and required references;
- incoming/outgoing continuity and setup/payoff links;
- coverage preset with editable required/optional slots;
- scene-level continuity and grammar findings, each linked to the exact field/shot;
- **Plan shots** as a proposal, never an automatic replacement.

**Plan again** must display a change set: shots kept, modified, added, removed, prompts/sketches/voice/takes made stale, and fields protected by locks. Existing filmed takes stay in the Library but are never silently detached from their historical shot revision.

### 16.8 Shot board and shot editor

#### Shot board

Cards and table rows are two views of the same data, not separate implementations.

Each shot exposes:

- thumbnail/sketch or selected-take poster;
- shot ID/number, coverage slot, purpose, duration, and approval state;
- one-line action and emotional turn;
- framing/camera summary and performance summary;
- speaker/dialogue indicator and measured speech fit;
- continuity handoff warning and reference completeness;
- prompt/sketch/voice/previs/take/edit status;
- stale reason and next action.

Board operations:

- insert before/after, duplicate with a new ID, split into two shots, merge with neighbor, move, and remove;
- convert a beat into a new shot while carrying its contract, references, and continuity state;
- copy/paste shot contracts with explicit reference and character remapping;
- select a coverage slot and see required/matched-shot relationships;
- compare against previous revision or adjacent shot;
- **Open in Create** for render settings without duplicating edits into a separate form.

#### Shot inspector

Tabs:

1. **Story:** purpose, objective, obstacle, reveal, turn, emotion, role, relation to previous/next.
2. **Action:** start state, ordered visible actions, end state, staging, props, and contacts.
3. **Camera:** size/design/angle/lens/composition/focus/movement/motivation and continuity-matched settings.
4. **Performance:** action verb, subtext, intensity, physical/face/voice behavior, listening, reaction, and end pose.
5. **Beats:** selects and edits the current beat in the timeline.
6. **Continuity:** incoming/outgoing state, matched shot, axis, screen side, eyeline, props, wardrobe, and intentional exceptions.
7. **Audio:** speakers, exact dialogue, voice line, ambience, foley, diegetic music, score, and duration fit.
8. **References:** identity/location/motion/style/audio roles, retention, priority, and missing assets.
9. **Prompt:** raw/compiled prompt, mode-specific preview, validation, verbatim override, and diff.
10. **History/Review:** revisions, approvals, comments, take reviews, and outstanding decisions.

Any field can be pinned/locked. Locking is visible in the field label and reported in every AI proposal.

### 16.9 Professional beat timeline

#### Two timeline scopes

- **Scene timeline:** shots arranged in story order, with duration, handles, approval, and continuity joins.
- **Shot timeline:** beats arranged inside one generated shot, with detailed creative tracks.

Do not turn the whole film into one enormous fine-grained beat timeline. Scene-level editing stays readable; the detailed beat editor opens for the selected shot.

#### Beat data requirements

Add stable beat IDs additively:

```yaml
shot_id: SC03_SH07
duration_frames: 144
fps: 24
beats:
  - id: beat_01
    from_frame: 0
    to_frame: 36
    action: Mara notices the letter in his hand.
    performance: Guarded; a small eye shift and held breath.
    camera: { type: static, framing: medium_close }
    sound: Rain and room tone continue.
  - id: beat_02
    from_frame: 36
    to_frame: 96
    action: He offers the letter; she does not take it.
    dialogue: <d>[English] You kept it.</d>
    speaker: Brother
    speaker_id: S2
  - id: beat_03
    from_frame: 96
    to_frame: 144
    action: She lowers the packed bag and faces him.
    performance: Restrained resolution; one breath before stillness.
    camera: { type: dolly, direction: in, amplitude: small, speed: slow }
```

The existing seconds-based serialization can be migrated at the service boundary. The editor works in integer frames to avoid floating-point and rounded-tenth drift. `cleanBeats` continues to enforce current limits: no overlaps, valid start/end, and at most five beats per shot. Compiler output ignores internal IDs.

#### Timeline tracks

- Action/blocking
- Performance/expression/listening
- Camera/framing/focus
- Dialogue/voice
- Lighting/atmosphere
- Sound/foley/music
- Motion principles and secondary-motion responses
- Continuity/handoff
- Review markers/comments

Tracks can be collapsed and muted from display, but hiding a track never removes its content from compilation.

#### Editing operations

- click empty space to add a beat at the playhead;
- drag to move; drag edges to trim; numeric from/to fields for exact input;
- split at playhead, duplicate, delete, merge with adjacent, and reorder where semantics allow;
- ripple subsequent beats or leave a deliberate gap with a visible **undirected moment** warning;
- snap to whole frames, quarter seconds, beat neighbors, and dialogue cue boundaries;
- zoom to selection, zoom to shot, and horizontal scroll for precise work;
- copy/paste beats with motion-style compatibility checks and speaker/reference remapping;
- convert beat to shot, or split shot at beat boundary with incoming/outgoing continuity review;
- undo/redo across all operations as one transaction per gesture, not one transaction per pointer-move event.

Every drag shows start, end, duration, affected neighbors, and whether it will scale, ripple, or clamp. Nothing silently changes another beat.

#### Duration changes

When shot duration changes, require an explicit policy:

- **Keep beat timings:** clamp only where necessary and show overflow.
- **Ripple later beats:** preserve relative durations from the edited boundary.
- **Scale all beats:** preview before/after timing and speech load.
- **Keep end fixed:** adjust the preceding beat or add a new beat.
- **Split into another shot:** recommended when content no longer fits the engine.

Show the effective engine duration and frame grid. For H3, distinguish official 4–15-second support from other engines/presets and flag shots outside the selected mode's limits before rendering.

#### Guidance and validation in the canvas

- speech-time estimate against actual recorded line duration when available;
- beat load warning when too many directions compete in a short interval;
- one-primary-action and one-primary-camera-move hints, not hard creative prohibitions;
- motion-principle room warning and style incompatibility;
- missing end state, gap/overlap, off-frame timing, missing speaker, and unresolved reference warnings;
- continuity handoff between this beat and the next, and this shot and the next;
- a visible total of directed versus undirected time.

Warnings link to the offending beat and field. Errors block only technical invalidity or impossible render input; creative rules remain dismissible with a reason.

#### Audio-aware editing

- waveform for an attached voice line or reference audio;
- dialogue cue and exact text at the corresponding frame range;
- actual voice duration versus allocated beat duration;
- mouth-state indicator for on-screen speech, off-screen voiceover, listening, and silence;
- J/L audio handoff markers where a sound continues across a shot boundary;
- optional audio scrubbing, mute, and playback rate without altering source media.

### 16.10 AI generation and professional change-set review

AI commands operate on a declared scope: selection, beat, shot, scene, act, or whole story. Examples:

- draft outline/scenes/shots/beats;
- strengthen causality or the scene turn;
- clarify a character objective without changing events;
- shorten dialogue while preserving exact meaning and speaker;
- add a reaction/cutaway/coverage shot;
- convert scene prose into shot coverage;
- rebalance beat durations;
- simplify an overloaded shot;
- propose alternatives rather than replace the current version.

Every AI result is a **pending change set**, not document text pasted over the current revision:

```yaml
change_set:
  id: cs_018
  base_revision: 12
  scope: SC03
  intent: Clarify why Mara chooses to stay.
  operations:
    - op: update_field
      path: scenes[SC03].turn
      before: Her brother leaves.
      after: Mara puts down the bag, making her choice to stay visible.
    - op: add_shot
      after: SC03_SH06
      shot: { purpose: Mara's decision registers on her brother. }
  protected_fields: [dialogue, character_identity, approved_camera]
  downstream_effects:
    stale_prompts: [SC03_SH06, SC03_SH07]
    stale_sketches: [SC03_SH07]
    preserved_takes: all
```

The review drawer provides:

- before/after text and structured field diffs;
- additions/removals/reorders with stable IDs;
- rationale and assumptions from the writer;
- fields protected by locks and any requested lock changes;
- downstream invalidations and render/cost implications;
- accept all, accept selected operations, edit before applying, regenerate proposal, or discard;
- apply as a new revision, with a named snapshot and one undo operation.

AI generation runs in the background without blocking editing. Results apply only if `base_revision` still matches; otherwise the user reviews a rebase/conflict instead of losing intervening work. Streaming tokens never stream directly into the production JSON.

### 16.11 Revision, autosave, undo, and multi-window safety

Use one revisioned transaction path for all story edits:

```text
UI gesture → validated story operation → expectedRevision check
          → atomic Productions write → new revision + undo record
          → change event to every open window → selection preserved
```

Required behavior:

- Every operation includes production ID, expected revision, actor, timestamp, and a semantic label.
- Local drafts persist across accidental window closure; blur, Enter, navigation, and playback flush pending edits.
- Autosave uses a short debounce for text and one transaction for a completed drag.
- Undo/redo covers text, reorder, split/merge, beat edits, template application, AI application, and approval changes.
- Named snapshots support **Story draft**, **Approved for storyboard**, **Approved for filming**, and user labels.
- Restore creates a new revision descended from the current state; it does not erase later history.
- Prompt history is related to, but not a replacement for, full-story revision history.
- Two windows editing the same production receive change events without losing local drafts. A revision conflict shows **Reload**, **Review both**, or **Save as new revision**; never silent last-writer-wins.
- Locked artifacts reject edits from agents and bulk operations while retaining an explicit unlock action.
- Cross-process writes use the same expected-revision/lock discipline identified for Blender and MCP access.

### 16.12 Preview and review workflow

Preview modes:

- **Storyboard:** current approved sketches in shot order.
- **Animatic:** sketches, duration, dialogue, sound cues, and simple transitions; no GPU render required.
- **Shot beats:** selected storyboard frame with beat highlighting at the playhead.
- **Takes:** actual selected clips, with the current shot/beat and contract beside them.
- **Continuity:** incoming/outgoing frames and state side by side.
- **Text:** screenplay/shot description with synchronized highlighting.

Playback behavior:

- play/pause, frame forward/back, shot previous/next, loop selection, playback speed, mute, and fullscreen;
- playhead is shared by preview, shot/scene timeline, inspector, and highlighted text;
- editing pauses playback only when necessary and never resets the playhead;
- missing sketches/takes use explicit placeholder cards, not blank frames;
- selecting a review issue seeks to its time interval and opens the relevant field.

Review states are **Draft → In review → Approved → Locked**, plus orthogonal **Changed**, **Stale**, and **Conflict** flags. Approval applies to a specific revision; any later content change reports what must be reapproved.

### 16.13 Keyboard, accessibility, and responsive behavior

Minimum command set, customizable later:

| Command | Action |
| --- | --- |
| Ctrl/Cmd+Z / Ctrl/Cmd+Shift+Z | Undo / redo |
| Space | Play / pause preview |
| J / K / L | Reverse / pause / forward playback |
| Left / Right | Previous / next frame |
| Shift+Left / Shift+Right | Previous / next beat or shot boundary |
| I / O | Set selected beat in/out when editing, or preview range otherwise |
| S | Split selected beat/shot at playhead |
| D | Duplicate selected scene/shot/beat |
| Delete / Backspace | Remove selection with appropriate confirmation |
| Ctrl/Cmd+A | Select visible shots when board has focus, not all text everywhere |
| Ctrl/Cmd+F | Find in current story |
| / or Ctrl/Cmd+K | Command palette |
| F | Focus selected scene/shot |
| ? | Keyboard shortcuts |
| Escape | Cancel current gesture/close drawer without discarding saved work |

Accessibility requirements:

- full keyboard navigation and visible focus;
- buttons for every drag/reorder/trim operation;
- numeric time inputs as alternatives to pointer trimming;
- ARIA roles and names for tree, tabs, timeline, tracks, playhead, dialogs, and live save/error status;
- status icons/text in addition to color;
- reduced-motion behavior and no required hover;
- screen-reader announcements for revision conflicts, applied AI changes, validation errors, and save failure;
- scalable text without clipped fields or horizontal page-level overflow.

### 16.14 Component and service architecture

Proposed renderer composition, reusing current controls where practical:

```text
StoryBuilder.jsx
├── StoryBuilderToolbar
├── StoryNavigator
├── StoryBreadcrumb
├── WorkspaceRouter
│   ├── OutlineEditor
│   ├── ManuscriptEditor
│   ├── ScreenplayEditor
│   ├── SceneContractEditor
│   ├── ShotBoard / ShotTable (shared with FilmBoard)
│   └── ShotEditor
├── StoryInspector
│   ├── StoryFields / PerformanceFields / CameraFields
│   ├── BeatFields / ContinuityFields / AudioFields
│   ├── ReferenceManifest / PromptWorkbench
│   └── ReviewAndHistory
├── StoryPreview
├── BeatTimeline
│   ├── TimelineRuler / TimelineTrack / BeatClip
│   ├── Playhead / SelectionRange / Waveform
│   └── TimelineValidation
├── ChangeSetReview
├── RevisionHistory
└── StoryCommandPalette
```

Suggested service boundary:

```text
storyOperations.js       pure, validated operations and inverse operations
storyRevision.js         expected revisions, undo/snapshots, conflicts, change sets
storySync.js             screenplay ↔ structure diff and explicit reconciliation
storySelection.js        stable selection paths and shared navigation
productions.js           persistence, existing shot/scene services, dependency invalidation
planner.js               AI proposals only; never direct document mutation
beats.js / contract.js   validation and prompt compilation
grammar.js / preflight.js linked canvas validation
```

Do not create a second story store in local React state. React holds drafts, selection, pending gestures, and pending change sets; Productions remains the persisted source of truth.

New operations should be pure and covered before IPC wiring: insert, reorder, split, merge, duplicate, update fields, apply template, apply change set, change duration policy, approve/lock, and restore as new revision. Existing `editScene`/`editShot` behavior remains available during migration.

### 16.15 Story Builder data rules

- Every act, scene, shot, beat, reference, comment, change set, and approval has a stable ID.
- Reordering changes order only. Split/merge creates new IDs and records ancestry.
- Beat IDs never become H3 speaker IDs. Speaker IDs belong to the production's global speaker registry.
- A field has one owner in the source-of-truth graph; derived text is marked derived and stores its source revision.
- Generated prompt text, generated screenplay text, and generated shot structures are independently revisioned.
- AI changes use the same validators and locks as manual changes.
- A stale flag records cause and affected artifact; it does not mean “delete.”
- Approvals reference content hashes. Cosmetic order changes may preserve content approval only if their semantic effect is explicitly reviewed.
- A template stores IDs and field values, not a copied prompt that can bypass locks.
- Deletion is soft at the production-history level and recoverable through undo/snapshots; generated media stays in the Library.

### 16.16 Edge cases to design and test

- generating a scene while the director edits one of its shots;
- switching scenes with unsaved text;
- reloading after a crash during autosave or AI application;
- two windows editing different fields of one shot and the same field concurrently;
- deleting a shot referenced by `continues`, matched coverage, continuity, a rough cut, or a change set;
- splitting a shot with an attached voice line or reference video;
- shortening a shot below dialogue duration or below H3's supported minimum;
- dropping a motion principle after changing animation style;
- reordering shots across an act boundary;
- reparsing screenplay after manual scene and shot edits;
- accepting part of an AI change set after the base revision advances;
- restoring an old story revision without reviving deleted files or invalidating unrelated new takes;
- 1,500-shot navigator and board with only visible editors mounted;
- unsupported engine mode hidden by the prompt compiler while the director still needs to see the creative field;
- all warnings resolved by intentional override with a reason rather than silently suppressed.

### 16.17 Story Builder implementation phases

#### SB0 — Shared selection and editing operations

- Introduce stable selection paths and beat IDs with backward-compatible loading.
- Implement pure story operations, inverse operations, expected revisions, and transaction events.
- Add focused service tests for split/merge/reorder/duration/locks/undo/conflicts.

**Exit:** current story data loads unchanged; operations pass tests; no UI rewrite has changed render behavior.

#### SB1 — Unified workspace shell and inspector

- Build the toolbar, navigator, breadcrumbs, resizable panes, selection synchronization, and persistent layout.
- Move Story Refine and Shot Drawer fields into shared scene/shot inspector components.
- Add story/scene/shot editing, filtering, status, stale reasons, and approval display.
- Preserve existing routes as links into the unified selection.

**Exit:** every current Story Refine and Shot Drawer edit is possible in Story Builder and visible in the existing board.

#### SB2 — Professional beat timeline

- Add scene/shot scopes, ruler, tracks, playhead, drag/trim/split/merge/duplicate, keyboard alternatives, validation, and undo.
- Add waveform, dialogue fit, motion compatibility, and duration policies.
- Migrate Create's Timeline to the shared component and compiler contract.

**Exit:** the same beats edited in Create or Story Builder produce identical validated compiled prompts.

#### SB3 — Screenplay/structure synchronization and AI change sets

- Add Outline/Manuscript/Screenplay views and explicit text/structure diffs.
- Implement pending change sets, selected-operation acceptance, base-revision checks, and downstream impact preview.
- Move story assistant and shot planner output into the shared review drawer.

**Exit:** no AI or reparse path can overwrite unreviewed work; every accepted operation is undoable and traceable.

#### SB4 — Preview, revisions, and production integration

- Add storyboard/animatic/beat/take/continuity previews and review seeking.
- Add snapshots, full-story history, conflict resolution, and approval gates.
- Connect coverage, references, prompt workbench, filming handoff, and final review.

**Exit:** a generated idea can be edited into an approved storyboard and handed to filming without leaving the workspace or losing revision history.

### 16.18 Story Builder acceptance scenarios

| Scenario | Required result |
| --- | --- |
| Generate then edit the whole story | Outline, scene, shot, dialogue, and beat edits are immediately visible in every view and preserved after restart. |
| Edit one shot without regenerating the scene | Only that shot and its explicitly dependent artifacts become stale; all other approvals remain intact. |
| Apply AI to a selected scene | A pending diff appears; rejected operations change nothing; accepted operations create one undoable revision. |
| AI result arrives after further editing | Base-revision conflict is shown; the newer manual work is not overwritten. |
| Reorder shots and acts | IDs, prompts, references, takes, and continuity links remain attached; act order stays valid. |
| Split a shot at a beat | Two shots inherit the correct fields and continuity; voice/reference ownership is reviewed; no duplicated media files are created. |
| Trim beats with pointer and keyboard | Both methods produce identical frame boundaries, no overlap, and one undo step per gesture. |
| Change shot duration | The chosen keep/ripple/scale/split policy is honored; speech and engine-limit warnings update immediately. |
| Change dialogue after recording | The old recording is visibly stale, not presented as matching the new words; previous media remains recoverable. |
| Edit in Story Builder and Create | Shared selection/data produce the same fields and compiled H3 timeline; no divergent copies. |
| Reparse edited screenplay | A text/structure diff appears before changes; manual shot edits are not silently replaced. |
| Restore a previous revision | Restoration creates a new revision and preserves subsequent history and generated media. |
| Work in two windows | Independent fields merge safely; same-field conflicts require review; no silent last-write-wins. |
| Large feature | Navigator, filtering, and scrolling remain usable with roughly 1,500 shots and lazy rendering. |
| Keyboard-only and reduced motion | All primary editing, timeline, review, and approval actions work without dragging, hover, or animation. |

### 16.19 Story Builder definition of done

Story Builder is complete only when:

- generated and manual stories use the same professional editor;
- acts, scenes, shots, and beats are editable without raw JSON or prompt-only workarounds;
- text, structure, timeline, inspector, and preview remain synchronized;
- every AI mutation is scoped, validated, reviewable, reversible, and lock-aware;
- every pointer editing operation has a keyboard-accessible equivalent;
- scene/shot/beat timing is frame-accurate and validated against speech and engine limits;
- revision history, snapshots, autosave, undo/redo, and multi-window conflicts are proven end to end;
- upstream changes explain downstream effects without deleting prompts, references, approvals, or takes;
- existing Projects, Story Refine, Shot Drawer, Create, and Story Explorer behavior can migrate to the shared components without two sources of truth;
- a director can go from generated idea to an approved, filmable storyboard entirely inside this workspace.

## 17. Storyboard generation and Blender VSE reference workflow

### 17.1 Product contract

After the director finalizes a story revision, IV Studio generates a **visual storyboard of the approved scenes, shots, and beats**. The default is one low-cost reference image per beat. These images are planning artifacts for the director and 3D animator—not final frames, not an AI video, and not a replacement for 3D work.

The approved storyboard then has two explicit destinations:

1. **Generate video:** selected storyboard images can guide the normal IV Studio shot-generation workflow.
2. **Export to Blender:** the same images, timing, prompts, and stable IDs are exported into a Blender bundle and reconstructed in the Video Sequencer Editor (VSE) as timing-accurate visual references.

Required invariants:

- The source is one approved story revision with stable scene, shot, and beat IDs.
- Every beat gets its own image by default; a shot-level or first/last-frame preset is an explicit alternative.
- Storyboard generation uses a user-selectable image model with a low-cost draft preset by default.
- Images never silently regenerate when the story changes.
- Exporting to Blender never requires generating AI video first.
- Storyboard strips never appear in the animator's final 3D render.
- Re-export never overwrites the animator's working `.blend` file.

### 17.2 End-to-end userflow

```text
Story Builder
  └─ Finalize story revision
       └─ Storyboard setup: model + scope + draft quality + references
            └─ Generate one image per beat in the background
                 └─ Review contact sheet / timeline / individual images
                      ├─ Regenerate or edit selected images
                      └─ Approve storyboard revision
                           ├─ Generate video in IV Studio
                           └─ Export to Blender
                                └─ Bundle images + timing + prompts + references
                                     └─ Blender VSE storyboard reference timeline
                                          └─ 3D animator recreates staging, action, and cameras
```

### 17.3 Stage 1 — finalize and preflight

The primary action is **Finalize story & generate storyboard**.

Before generation, IV Studio validates and summarizes:

- approved story revision, acts, scenes, shots, and beats;
- missing actions, durations, speakers, characters, locations, and references;
- shot and beat start/end frames, fps, and effective engine durations;
- continuity and overloaded-beat warnings that would make an image misleading;
- total image count, selected model readiness, estimated time/cost, and available disk space.

Technical errors can block the affected beat while allowing valid beats to continue. Creative warnings are shown for review but can be accepted intentionally. Finalizing locks the source revision for that storyboard; it does not prevent later story editing.

### 17.4 Stage 2 — storyboard setup

The setup panel contains:

| Option | Default | Behavior |
| --- | --- | --- |
| Image model | Least expensive suitable ready model | User can select any compatible model returned by the existing image-model service. Show provider, local/cloud, readiness, relative speed/cost, reference support, and missing setup. |
| Quality | Reference draft | One image, low resolution/model-appropriate draft settings, no finishing or upscaling. Approximately 0.5–1 MP where the model supports it. |
| Coverage | One image per beat | Alternatives: one per shot, first and last per shot, selected beats only. |
| Scope | All beats needing images | Entire film, act, scene, selected shots, missing, stale, or selected beats. |
| Aspect ratio | Film aspect | Required for composition consistency; warn before changing it for an existing storyboard. |
| Visual consistency | Approved film/character/location references | Each reference has an explicit identity/location/wardrobe/style role; do not attach unrelated media. |
| Execution | Ready local option first | Local or user-selected cloud. Paid execution requires the normal price/approval behavior. |
| Revision behavior | Generate missing only | Never replace approved images without an explicit regenerate action. |

Model selection is persisted as a user preference and recorded per image. A model switch creates a new generation batch; it does not silently make previous images look as if they came from the new model. Do not default to H3 video/stills merely because H3 is the video engine; use a suitable low-cost image family from the existing `list_image_models`/image-service capability data.

### 17.5 Stage 3 — per-beat prompt compilation

Each image prompt is compiled from the approved creative contract, not generated from an isolated generic sentence.

Prompt inputs:

- film look and visual medium;
- scene purpose, location, time, weather, and lighting baseline;
- shot purpose, size, angle, orientation, lens/composition, and camera position;
- beat action, pose, expression, eyeline, and relevant performance state;
- character identity, wardrobe, props, positions, and spatial relationships;
- important foreground/midground/background landmarks;
- approved reference-image roles and priorities;
- the exact moment the beat image should communicate.

Example beat-image brief:

```text
A cinematic medium close-up storyboard frame inside an apartment at dusk.
Mara stands at screen-left beside a packed bag, looking at her brother at the
doorframe on screen-right. She has lowered the bag from her right hand and
holds a restrained, resolved expression. Soft window light from camera left,
low warm room bounce, weak cool hallway edge. Eye-level 50 mm composition,
shallow background detail, apartment geography and wardrobe preserved from
the approved references. One clear moment, no panel borders, no labels, no text.
```

Compiler rules:

- The image illustrates the beat's representative moment, normally its clearest action/end pose; do not describe several sequential moments in one still.
- Camera motion becomes a static composition, not a list of movement instructions.
- Keep identity and geography from references; do not ask an image model to invent them differently on every beat.
- Keep labels, shot numbers, arrows, timestamps, watermarks, and panel borders out of the generated pixels. VSE strip names and metadata carry those labels instead.
- Store the compiled prompt and field fingerprint so later changes can be explained and selectively invalidated.
- A user can edit the beat's image prompt independently as an explicit override without changing the story beat.

### 17.6 Stage 4 — generation queue and cache

Generation runs in the background with per-beat status:

**Pending → Generating → Ready for review / Failed / Cancelled**, followed by **Approved**, **Stale**, or **Needs regeneration**.

Required behavior:

- one image per beat by default, with a stable storyboard-image ID;
- controlled concurrency and the existing local/cloud queue and cost safeguards;
- retry one failed beat without restarting the batch;
- cancel remaining work without deleting completed images;
- no paid fallback to another provider without explicit approval;
- unchanged approved beats are not regenerated;
- a new generation batch references the exact source story revision and model settings.

An image cache key includes:

```text
beatId + sourceFieldFingerprint + compiledPrompt + model + modelSettings
+ aspect + referenceContentHashes
```

A completed image record includes file path, content hash, dimensions, model, settings, prompt, references, generation time/cost, source revision, approval state, and superseded-image history.

### 17.7 Stage 5 — storyboard review and approval

The storyboard workspace has:

- **Scene contact sheet:** scenes and shots in order, every beat labeled outside the image;
- **Timeline view:** images positioned over their beat ranges;
- **Image inspector:** full image, beat fields, prompt, model, references, and versions;
- **Compare:** current candidate against previous or approved image;
- **Filters:** failed, missing, stale, unapproved, changed, or model/batch.

User actions:

- regenerate one image or selected images;
- edit the image prompt and try again;
- open the underlying beat in Story Builder;
- select a different image model for a retry;
- accept the current image or restore an earlier version;
- export a contact sheet with labels outside the generated frames;
- approve the storyboard revision for video or Blender.

The source story and the image approval are separate. Editing a beat marks its images **Stale** and explains the changed fields; it does not delete or automatically replace them. Unchanged images remain approved.

### 17.8 Branch A — generate video in IV Studio

For the normal video path:

- the user chooses whether an approved storyboard image becomes a shot's first frame, last frame, or reference image;
- the H3 compiler still uses the complete shot contract, beats, dialogue, performance, and reference manifest;
- beat images are not all attached automatically and do not consume H3 reference slots without a visible selection and budget check;
- low-cost storyboard images remain planning assets unless deliberately selected as video references;
- generated video takes and storyboard images retain separate identities and approval states.

Approving a storyboard does not require video generation. Exporting to Blender does not require this branch at all.

### 17.9 Branch B — export storyboard and timing to Blender

The Blender bundle gains a versioned storyboard manifest and media:

```text
<bundle>/
  bundle.json
  film.json
  storyboard.json
  media/
    storyboard/
      SC03/SC03_SH07/beat_01.png
      SC03/SC03_SH07/beat_02.png
      SC03/SC03_SH07/beat_03.png
    characters/…
    locations/…
    audio/…
  previz_build.py
  scenes/
```

`storyboard.json` contains:

```yaml
schemaVersion: 1
bundleId: <bundle id>
storyboardRevision: <approved revision>
sourceStoryRevision: <story revision>
fps: 24
fpsBase: 1
aspect: 16:9
modelBatches:
  - model: <selected image model>
    preset: reference-draft
shots:
  - sceneId: SC03
    shotId: SC03_SH07
    startFrame: 0
    endFrame: 144
    beats:
      - beatId: beat_01
        fromFrame: 0
        toFrame: 36
        image: media/storyboard/SC03/SC03_SH07/beat_01.png
        sha256: <content hash>
        action: Mara notices the letter.
        camera: Medium close-up, eye level.
        prompt: <compiled image prompt>
        sourceFingerprint: <field hash>
        imageRevision: 3
```

Rules:

- Frames are stored zero-based and end-exclusive in the interchange manifest.
- The bundle includes only approved images by default; missing/stale images produce explicit placeholders and export warnings rather than silently substituting unrelated frames.
- Image paths are relative, portable, and verified to remain inside the bundle.
- The bundle records image prompts and provenance but no credentials or signed URLs.
- Existing film, character, location, audio, and staging data reuse the current bundle path rather than creating a second project format.

### 17.10 Exact Blender VSE reconstruction

Blender creates a dedicated **IVS Storyboard Reference** VSE scene with the same fps/fps-base and time mapping as the working previz scene.

For each beat:

```text
blenderStripStart = fromFrame + 1
blenderStripEndExclusive = toFrame + 1
```

The `+1` converts the zero-based, end-exclusive story timing into Blender's one-based timeline. Example for a six-second shot at 24 fps:

| Beat | Story frames, end-exclusive | Blender VSE strip |
| --- | --- | --- |
| Beat 1 | 0–36 | Starts frame 1; covers frames 1–36 |
| Beat 2 | 36–96 | Starts frame 37; covers frames 37–96 |
| Beat 3 | 96–144 | Starts frame 97; covers frames 97–144 |

The VSE reconstruction includes:

- one image strip per beat, spanning exactly that beat's frames;
- shot and beat markers with human-readable labels;
- strip names such as `SC03_SH07 · beat_02`;
- custom properties for bundle, storyboard revision, scene, shot, beat, prompt, action, camera, source fingerprint, image revision, and content hash;
- dialogue/voice strips on their own audio channels with the same timing;
- optional separate scenes for each exported film scene to keep long films manageable.

The reference scene is for scrubbing and comparing against the animator's 3D scene. The working scene may also receive an optional `REF_STORYBOARD` channel, **muted and excluded from rendering by default**, for users who prefer everything in one VSE.

### 17.11 Animator workflow and render isolation

The intended Blender experience is:

1. The animator opens the generated previz/working `.blend`.
2. The **IVS Storyboard Reference** scene is available beside it in the Scene selector.
3. Scrubbing shows the current beat image, shot/beat markers, and optional dialogue timing.
4. The animator returns to the working scene to recreate geography, cameras, blocking, performance, and timing in 3D.
5. The rendered output contains only the 3D scene and intentional audio—not storyboard images.

Required protections:

- reference strips never feed Blender's final render;
- importing creates a new scene and never clears the user's existing work;
- storyboard images are not packed into final AI guidance videos;
- later 3D renders and storyboard references retain separate IDs and provenance;
- the UI clearly labels the images **Reference only — not final frames**.

### 17.12 Revisions and re-export

When the story or storyboard changes:

- only affected image records become stale;
- unchanged images and their VSE timing remain stable;
- changing beat duration marks both the image-timing map and affected 3D work as needing review;
- re-export creates a new bundle/bundle revision and never overwrites the animator's `.blend`;
- a change summary lists image additions/removals/replacements and timing moves before export;
- the animator can compare old and new reference VSE timelines and choose when to reconcile manually;
- replacing an image with the same beat ID does not require recreating its identity, but a new render revision is recorded.

No folder watcher silently changes an animator's working scene or an approved storyboard.

### 17.13 UI and service implementation map

**Renderer**

- Add `StoryboardWorkspace` with setup, contact sheet, timeline, inspector, compare, and approval views.
- Reuse Story Builder selection, revision, model-picker, queue, and change-review components.
- Add **Generate video** and **Export to Blender** actions after storyboard approval, with missing/stale-image warnings.
- Reuse the existing image-family presentation rather than hard-coding a new model catalog.

**Services**

- Add a focused storyboard service for prompt compilation, batches, cache, revisions, image records, and approval.
- Reuse `images.js` for model discovery and generation; do not add another model backend.
- Extend `productions.js` with storyboard source revisions, stable beat/image links, and stale invalidation.
- Extend `src/service/blender.js` to copy storyboard media and write `storyboard.json`.
- Extend `resources/blender/previz_build.py` and the Blender add-ons to build the reference VSE scene, markers, strips, metadata, and render isolation.
- Keep MCP additions narrow: generate/get/retry/approve storyboard and export the existing Blender bundle, all with revision checks and approval behavior.

**Data**

- Store storyboard revisions separately from the source story revision.
- Preserve model and prompt provenance per image.
- Use stable beat/image IDs and content hashes for cache, idempotent export, and VSE reconciliation.

### 17.14 Storyboard implementation phases

#### SB5 — Storyboard contract and model selection

- Define storyboard/image records, batch manifest, source fingerprints, and revision states.
- Add the model-selection/setup panel using existing image-model readiness and pricing data.
- Implement per-beat prompt compilation and golden prompt fixtures.

**Exit:** a user can inspect the exact model, prompt, references, count, and cost before generation.

#### SB6 — Generation, review, and cache

- Implement background generation, per-beat status, retries, cancellation, content cache, image history, and approval.
- Build the contact sheet, timeline, inspector, compare, and stale-image behavior.

**Exit:** one low-cost image per beat is generated, reviewable, and unchanged approved images are never needlessly regenerated.

#### SB7 — Blender reference VSE export

- Extend bundles and scene builders with `storyboard.json`, media, exact strips, markers, metadata, and the dedicated reference scene.
- Add missing/stale export warnings and re-export change summaries.

**Exit:** a three-beat shot produces three correctly timed VSE image strips and no storyboard imagery in the final 3D render.

#### SB8 — Video handoff and revision polish

- Add deliberate storyboard-image selection for first/last/reference video inputs.
- Add contact-sheet export, old/new VSE comparison, and complete revision/dependency UX.

**Exit:** both video and Blender paths use the same approved storyboard without divergent copies or silent reference changes.

### 17.15 Storyboard and Blender VSE acceptance tests

| Scenario | Required result |
| --- | --- |
| Finalize a three-beat shot | Exactly three draft images are queued with the selected model and one prompt per beat. |
| Change the selected image model | New images use and record that model; previous images retain their original provenance. |
| Review failures | One failed image can be retried while completed images and approvals remain intact. |
| Regenerate an approved image | The user explicitly chooses it; previous versions remain recoverable. |
| Edit one beat after approval | Only that beat's images become stale; other images and timings remain unchanged. |
| Re-export an unchanged storyboard | Bundle/image IDs and content hashes remain stable; no duplicate generation or import occurs. |
| Export three beats to Blender | Three VSE strips start at frames 1, 37, and 97 in the example and cover exactly 36/60/48 frames. |
| Open the animator's existing file | A new reference/previz scene is created; existing scenes and `.blend` path are not overwritten. |
| Render the 3D animation | Storyboard strips are absent from the render; only intentional 3D imagery and audio remain. |
| Export with missing/stale images | The export shows exact warnings/placeholders and never substitutes an unrelated image. |
| Use an image for video | Only the deliberately selected image becomes first/last/reference input; H3 reference budgets remain enforced. |
| Change beat duration | Re-export reports the exact VSE timing change and does not silently modify the animator's working file. |
| Real Blender reopen | Reference scene, strip ranges, markers, custom properties, and relative media paths survive save/reopen. |

### 17.16 Definition of done for this workflow

- Story finalization can produce a complete, reviewable per-beat storyboard.
- The user can select a low-cost compatible image model and see readiness, settings, and cost before rendering.
- Each image is traceable to its story revision, beat, prompt, references, model, and approval.
- Storyboard approval cleanly branches to either video generation or Blender export.
- Blender receives exact VSE image timing, markers, prompts, and stable metadata.
- Reference images are usable by the 3D animator and cannot leak into the final render.
- Caching, stale invalidation, retries, and re-export are idempotent and revision-safe.
- Real generated images, a real Blender VSE scene, and a real 3D test render pass the acceptance scenarios.

## 18. Implementation sequence

**First vertical slice:** deliver Story Builder through SB0–SB4 in section 16 and its storyboard handoff through SB5–SB8 in section 17 while using the same contract, compiler, and benchmark work below. Do not build a separate Director Workspace first and leave story editing fragmented; Story Builder is the initial Director Workspace for narrative, shots, and beats, and the approved storyboard is the shared handoff to video or Blender.

### Phase 0 — Contract and measurement foundation (P0)

- Introduce artifact IDs/revisions/approvals and the extended Shot Contract with backward-compatible defaults.
- Define model-neutral camera, lighting, performance, reference, continuity, and sound schemas.
- Build the fixed creative benchmark and baseline current H3 outcomes.
- Inventory Slate/current presets into the normalized template schema without changing their source notices.

**Exit:** existing shots load unchanged; new contracts round-trip; benchmark results are recorded; no render behavior changes without a versioned compiler selection.

### Phase 1 — Unified H3 compiler and validator (P0)

- Implement all supported official modes through one adapter.
- Verify and add last-frame-only L2VA if the underlying graph supports it.
- Add six-section Ref2VA compilation, speaker registry, reference budgets, retention roles, and timing/audio lint.
- Store compiler/guide versions and exact compiled prompt on every run.
- Add golden tests for all mode templates and failure cases.

**Exit:** official structure tests pass for every advertised mode; no unresolved labels, invalid cut times, wrong reference roles, or silent unsupported claims.

### Phase 2 — Director Workspace and creative catalogs (P0)

- Build the unified shot/scene editor and approval/diff flow.
- Add the full camera, lighting, mood, performance, genre, coverage, and transition catalogs.
- Add parameterized presets, field locks, conflict resolution, custom templates, and visual examples.
- Connect staging and Blender metadata to the same contract.

**Exit:** a director can plan a scene without editing raw JSON or relying on prompt snippets; approved fields survive writer and template operations.

### Phase 3 — Continuity, coverage, and retake intelligence (P0/P1)

- Implement the persistent continuity ledger and matched-shot relationships.
- Add coverage-sufficiency checks and actual-clip join review.
- Implement the budgeted retake ladder and artifact dependency invalidation.
- Add script/storyboard locks and selective downstream reapproval.

**Exit:** a scene's selects cut together with documented continuity; upstream changes identify exact affected artifacts without deleting approvals.

### Phase 4 — Production house and post completion (P1)

- Complete `production.md`: budget, call sheets, shoot days, daily reports, circle takes, editorial stages, delivery, and archive.
- Add sound cue sheets, ADR/foley/ambience/music checklists, stems, mix review, and sound lock.
- Add shot matching/grade revisions, credits, captions/localization, rights manifest, and final QC.

**Exit:** a short film can go from script lock through master/archive with signed creative, technical, and rights gates.

### Phase 5 — Scale, evidence, and specialization (P2)

- Add model capability routing based on benchmark evidence.
- Add collaborative review, comments, roles, and merge-safe revisions.
- Add capacity forecasting, multi-pod scaling, series/reel workflows, and optional hosted official H3 2K finishing.
- Expand genre packs and community template import only with schema validation and provenance.

**Exit:** feature-scale work remains navigable and cost-visible; template recommendations cite measured outcomes.

## 19. Acceptance criteria for “full AI movie production suite”

The suite should not be called complete until it can demonstrate all of these with real generated footage:

1. **Story control:** a director can lock a screenplay, revise one scene, and see exactly which shots/assets need reapproval.
2. **Performance control:** a silent reaction and a spoken confrontation produce visibly different, contract-aligned behavior.
3. **Camera control:** standard shot-list options compile into distinct, reviewable camera behavior, with unsupported options labeled honestly.
4. **Mood control:** changing only the mood preset changes coordinated light/composition/performance/sound choices without destroying story locks.
5. **Reference control:** identity, location, motion, style, video, and audio references keep separate roles and valid retention sections.
6. **H3 compliance:** every advertised mode emits the official required structure and respects duration, reference, speaker, and timing constraints.
7. **Continuity:** matched OTS shots, action joins, props, wardrobe, screen direction, lighting, and sound survive the selected cut or generate visible review findings.
8. **Retakes:** the system preserves accepted work, changes one variable at a time, and escalates after repeated failure instead of endlessly rewriting.
9. **Editorial:** the director can assemble coverage, review actual joins, lock picture, and reopen a revision without losing prior states.
10. **Sound:** dialogue is intelligible, ADR/foley/ambience/music have owners and cues, and the final mix passes review and technical checks.
11. **Production operations:** approved shots become a call sheet/queue; spend, failures, selects, reshoots, and daily completion are visible.
12. **Delivery:** the final master has creative/technical QC, correct credits/captions, rights provenance, checksums, versions, and a reproducible archive.
13. **Evidence:** every recommended creative template has benchmark results and known failure modes; no option is marketed as deterministic control.

## 20. Product guardrails

- Never silently rewrite a director-approved prompt, performance, or continuity rule.
- Never let a mood/genre preset override identity, plot, consent, or explicit field locks.
- Never claim a generated take matches a reference that the reviewer did not inspect.
- Never equate more prompt detail with better direction; overload is a preflight warning.
- Never hide model limitations behind generic “cinematic” language.
- Never automatically spend on every shot in a feature without approval, estimate, and budget controls.
- Preserve source words, visible text, names, languages, and cultural details exactly unless revision is requested.
- Store performer consent and asset licenses alongside references; do not treat technical ability to imitate as permission.
- Keep intentionally unconventional choices possible with documented overrides.
- Keep a fully manual path: no writer, planner, reviewer, or agent is required to approve the director's own vision.

## 21. Research sources

Primary H3 sources:

- [MiniMax H3 official model card and system/input specifications](https://huggingface.co/MiniMaxAI/MiniMax-H3)
- [Official H3 prompt-writing skill and mode workflow](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/SKILL.md)
- [Official base text/keyframe prompt guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/base-en.txt)
- [Official full-reference Ref2VA prompt guide](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/h3-prompt-writing/references/ref-en.txt)
- [Official H3 skills catalog](https://github.com/MiniMax-AI/MiniMax-H3/tree/main/skills)
- [Official 3D animation short workflow](https://github.com/MiniMax-AI/MiniMax-H3/tree/main/skills/3d-animation-short-generator)
- [Official standardized shot-table specification](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/3d-animation-short-generator/references/shot-table-spec.md)
- [Official assembly and final-review checklist](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/3d-animation-short-generator/references/qc-checklist.md)
- [Official generation-failure and drift fallback policy](https://github.com/MiniMax-AI/MiniMax-H3/blob/main/skills/3d-animation-short-generator/references/fallback-policy.md)

Additional cinematic prompting and film-language references:

- [Runway Gen-4 Video Prompting Guide](https://help.runwayml.com/hc/en-us/articles/39789879462419-Gen-4-Video-Prompting-Guide)
- [OpenAI Sora 2 Prompting Guide](https://developers.openai.com/cookbook/examples/sora/sora2_prompting_guide)
- [StudioBinder camera-angle overview](https://www.studiobinder.com/blog/types-of-camera-shot-angles-in-film/)
- [StudioBinder camera-movement overview](https://www.studiobinder.com/camera-shots/camera-movements/)

Internal implementation references: `production.md`, `blenderintegration.md`, `src/service/{productions,h3guide,contract,beats,camera,staging,grammar,filmcraft,review,bible,preflight,screenplay}.js`, `src/renderer/src/components/{Projects,FilmBoard,StoryRefine,StoryExplorer,StoryMap,Create,CraftKit}.jsx`, and `resources/slate/`.

## 22. Settled product decisions

- The production artifact graph—not the prompt—is the source of truth.
- Story Builder is the first unified creative surface: generated and manual stories, scenes, shots, and beats share one professional editor and one revisioned transaction path.
- Approved beats produce one low-cost, user-selected-model storyboard image each; the same approved storyboard feeds video or a dedicated, render-isolated Blender VSE reference scene with exact frame timing.
- AI never edits the production directly; it returns validated pending change sets reviewed against the base revision and field locks.
- IV Studio remains a director-controlled suite, not an autonomous “make a movie and hope” button.
- H3's official mode structures are hard compiler contracts; cinematic vocabularies beyond them are validated per model.
- Films are planned as scenes and shots with editorial control, not as one monolithic generation.
- Camera, lighting, mood, acting, coverage, and sound use structured options plus custom extensions.
- Every preset is parameterized, inheritable, versioned, and measured; prompt snippets alone are insufficient.
- Full manual control, verbatim prompts, intentional rule breaks, and human approval remain permanent features.
- `production.md` owns the operational production-house roadmap; `blenderintegration.md` owns the Blender reliability plan; this document supplies the missing creative/director, model-compiler, and template architecture that connects them.
