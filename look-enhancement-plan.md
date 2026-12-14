# Look Enhancement Plan: Hermes Prompt Direction for LookDev and Every Video Mode

**Vision:** Whether you bring a full Blender previz package (repainted stills + guiding video + audio), a character
with a stack of LoRAs, a couple of reference photos, or only a one-line idea, Hermes writes and enhances the prompt
around **whatever you actually attach**. Every LookDev and Create refine option — modes, reference roles, camera,
timed beats, motion principles, stacked LoRAs, RefMods, and audio — is respected without forcing you to type prompt
boilerplate.

### Implementation status (`feat/hermes-look-enhancement`)

- **Implemented and tested (Phases 1–4):**
  - `src/service/lookbrief.js`: per-kind media and RefMod labels, Subject merge map with identity deduplication and
    backdrop exclusions, full LoRA stack (Pika + character + bible + shot), trigger ledger, adaptive precedence,
    rewrite invariant validation, and stack/mode/style clash checks.
  - **LookDev page:** dynamic image-model header badge; picture role chips; director's note with **Apply note**,
    **Tighten**, **Enrich**, **Distill** craft tools; writer-named **Write / refine with Hermes** button; **3 variants**;
    **Undo writer** with prompt history; Look DNA with palette swatches; shot/scene **Lock look**; all-reference
    vision (>6 via contact sheet); deterministic post-pass (restores `<Picture 1>` composition lock and Cinema
    phrases; warns on unused `<Picture N>`, clay/viewport words, negative phrasing, and text-only Hermes models).
  - **External projects & multi-model LookDev:** `+ New external project…` creates standalone boards outside any
    film (`data/lookdev-external.json`) with **Edit guide image / video frame** (0–100% scrub) and **Generate new
    from words** modes, plus auto-brief on guide upload, project look notes, and a **Make lookbook** builder. Any
    ready **image model and checkpoint** (MiniMax H3 Image, Flux, Krea, Qwen, ChatGPT Images, GPT Image…) can run
    with family-matched LoRAs (switching models clears old LoRAs and warns on mismatches), family-aware reference
    caps, and **negative prompt / steps / CFG** controls where supported. Renaming or changing the guide stales
    earlier generations.
  - **LookDev → Create handoff:** approved frames carry **Look DNA** onto Create's "Your shot" card (both **Use as
    first frame** and **Send as reference**). The Progress tab has **Brief scene with writer** (batch briefs) and
    **Send frames → Create** (2–6 approved beat frames handed off as one-take `H3Keyframes` for transition writing).
  - **Create → Video:** `previs` / `role` / `roleHint` preserved into requests and approvals, real `<Video N>` previs
    rewrite with extracted frames, picture role chips and RefMod role/note fields, and an always-available multimodal
    **Enhance with …** diff (**Use this prompt / Dismiss**) across Text, Frames, Continue, and every References mix.
  - **Create → Image (`src/service/imageenhance.js`):** **Enhance with Hermes** (or the chosen writer) on Generate
    and Edit prompts across H3 Image, Flux.2/3 Klein, Krea 2, Qwen Image, Z-Image, ChatGPT Images, GPT Image, and
    RunPod H3 — seeing attached pictures, preserving LoRA triggers, tidying negative prompts only for families that
    use them, and showing a diff before applying.
  - **Approval & overnight queue:** approved setups snapshot the Shot Look Brief; brief edits turn setups `stale`;
    render-time enhancement enforces the invariant gate, falls back to the approved prompt on failure or timeout,
    and caches `enhancedPrompt` across resume and retry; Approved mode adds **Check approved shots** preflight,
    policy badges, `Briefing…` status, and an **As approved vs As rendered** diff.
  - **Installer:** `install.sh --recommended-loras` (`download-models.mjs --loras`) installs the pinned 8-LoRA H3
    shelf; `--hermes-setup` runs `hermes setup` + `hermes model` with vision-model guidance.
  - **Verification:** `npm run build` passes; all 670 preload IPC channels have main handlers; `npm run test:all`
    passes **132/134** test files, including `test/lookbrief.mjs`, `test/imageenhance.mjs`, and expanded `lookdev`
    (16 checks), `promptenhance`, `preflight`, `create-setups`, and `renderqueue` suites (`credits` and `muse` fail
    identically on untouched `main`).
- **Remaining future work:** "From your shelf" LoRA stack suggestions (§8.3); one-click confirmation of
  Hermes-suggested `auto` roles; passing Create's Cinema chips and the Pika adapter into `buildLookBrief` in `main`;
  writing `refMap` roles back into Create's media tray; Seedance/LTX-specific render-time enhancer dialects; a
  queue-level "approved text only" override; Hermes LoRA weight-change diffs; and full cross-shot `continuityCheck`
  in the overnight preflight.

---

## 1. Two entry paths, one Hermes directing brain

- **Path A — Blender previz → LookDev → Create:**
  1. **Look Development (optional, `LookDev.jsx` / `src/service/lookdev.js`):** Upload a Blender previz still (or
     the app's own 3D-blockout storyboard frame) as `<Picture 1>`, plus optional character, wardrobe, and
     environment references. Hermes writes the photoreal repaint prompt for **MiniMax H3 Image**. You generate,
     compare, and approve the finished look frame.
  2. **Create → Video (`Create.jsx` / `src/service/studio.js`):** Send the approved frame(s) into Create alongside
     an optional Blender guiding video and audio. Hermes writes the video prompt so H3 keeps the repainted look and
     follows the guiding camera and blocking.
- **Path B — Direct Create, no Blender / LookDev / previz / audio:**
  Go straight to Create with a character (LoRA or RefMod), extra **reference pictures** (face, wardrobe, prop,
  place), additional **LoRAs**, and **RefMods** — or just words. Hermes writes or enhances the prompt for **any**
  Create mode:
  - **Text:** no media at all — words, character bible, Cinema setups, and LoRAs carry the shot.
  - **First / last frame:** one opening picture, or an opening + closing pair (or 2–6 keyframes in one take).
  - **References (Ref2VA):** any mix of cast/place/prop/wardrobe pictures, look-dev frames, a guiding/previz video,
    and audio — or RefMods alone with no attached files.
  - **Continue a video:** carries a source clip forward from its last frames, optionally landing on an end frame.

**The promise:** LookDev, previz video, and audio are **always optional in Create**. Zero mandatory typing:
whatever pictures, LoRAs, RefMods, and settings you supply are enough; a plain-words note from you is optional
direction on top.

**The production rhythm:** Edit and direct each shot with Hermes → click **Approve setup** on every shot (or
**Approve whole scene**) → open **Render queue → Approved overnight** and render the whole batch unattended while
you sleep. What you approved is exactly what renders — safely, deterministically, and with a clear morning report
(see §7).

---

## 2. What already works today — and the gaps this plan closes

Techlit Studio already has the bones of this pipeline:

- **LookDev "Refine the prompt"** (`LookDev.jsx:468` → `lookdev.refinePrompt`, `src/service/lookdev.js:228`) sends
  `<Picture 1>` and extra references to the Settings → Prompt writer (including Hermes over ACP) with a
  photoreal-repaint system prompt (`HERMES_SYSTEM`), scene heading, action, camera, film look notes, and LoRA names.
- **Create's writer & craft tools** (`PromptWriter.jsx`, `CraftKit.jsx`, `src/service/filmcraft.js`) provide "Write
  it for me", Director's note, Tighten / Enrich / Distill / Stronger shot / New angle, 3 variants, and the
  165-setup Cinematography picker (12 Slate groups: Film Stocks, Lighting Setups, Realism, Lens Characteristics,
  Camera, Mood & Atmosphere, etc.).
- **Mode-aware prompt assembly** already exists: `prompter.js` writes base prompts (`integrated_multimodal_description`,
  `overall_soundscape`, `non_diegetic_music`) for Text/Frames/Continue, six-section Ref2VA prompts for References,
  Seedance 2.5 `@image/@video/@audio` prompts (`seedwriter.js`), and LTX 2.5 paragraphs (`ltx.js`).
- **Video prompt passes & direction controls** already include "Rewrite from previs" (`previzrewrite.js`), the
  "Enhance — natural motion & cinematic" toggle (`promptenhance.js`), timed beats (`beats.js`), structured camera
  (`camera.js`), and the Shot Contract (`contract.js`).
- **LoRA & RefMod infrastructure** already supports stacking: per-LoRA strengths, favourites, trigger words, and
  `autoTrigger` preferences (`civitai.js:310-319`), tested H3 LoRAs with mode compatibility (`recommended.js`),
  character bible LoRAs (`bible.js:64-67`), Pika H3 Flex adapters (`plan.js:223`), and up to 8 RefMods with
  Full / Partial / Style retention (`refmods.js`, `plan.js:287-295`).

### The gaps causing manual prompt typing today

1. **LookDev Hermes is half-blind and overwrites silently.**
   - `lookdev.js:233` slices the input to the first **6 pictures**, even though H3 Image accepts 16.
   - References are plain file paths with **no roles**: Hermes must guess which picture is the face, wardrobe, or place.
   - Structured `beat.cinema` setups and the film's `lookbook` fields (palette, lens, texture) are not passed as
     structured inputs.
   - `refinePrompt` overwrites `record.prompt` immediately (`lookdev.js:259`) with no diff, variants, or undo.
2. **Create's "Rewrite from previs" never looks at the video.**
   - `previzrewrite.js` receives `{ prompt, seconds, mode, previs }` as text only — no frames from the Blender clip,
     no look-dev pictures, and no audio.
   - It hardcodes `<Video 1>` (`previzrewrite.js:11`), even if another video was attached before the previz.
   - `Create.jsx:727` marks an uploaded previz as `m.previs = true`, but `Create.jsx:398` strips that flag from the
     request, and `isPrevis()` (`staging.js:263`) only matches paths inside `/previs/*.mp4`. An uploaded Blender clip
     therefore misses `PREVIS_RULE` (`prompter.js:310`).
3. **Create's "Enhance" toggle is text-only and form-blind.**
   - `promptenhance.js` only receives `{ prompt, seconds, mode, camera, character, motionStyle, strength }`
     (`Create.jsx:371`, `studio.js:523`). It never sees attached media or audio.
   - It does not receive timed beats, motion principles, cinema setups, LoRAs, RefMods, locks, intent, or the voice
     line — so it can add movement or lighting that contradicts the timeline.
   - At render time it runs *before* `planPreviews` compiles `withCamera` and `withBeats` (`studio.js:521` vs
     `plan.js:211`), so Hermes cannot see the final brief the model will read.
4. **Multi-LoRA stacking is invisible to Hermes.**
   - A single H3 shot can load three layers of LoRAs at once (`plan.js:223,228`): the **Pika H3 Flex adapter** (at
     strength 1), the **character's main LoRA + character-bible LoRAs** (`models.h3.loras`), and the **shot's
     `extraLoras`** (0–1.5 strength each).
   - Hermes never receives this stack, each LoRA's job (character, style, motion, camera, physics, effect), or its
     trigger words and placement rules. Rewrites can silently drop a trigger phrase, describe a look a style LoRA
     already supplies, or fight a camera/physics LoRA.
   - Pre-flight stacking checks (`preflight.js:39-44`) only count `extraLoras`, missing character, bible, and Pika
     LoRAs — and never check whether a Frames-only LoRA (e.g. 360° Orbit, Natural Face Speech, Head-mounted FPV) was
     attached to a References shot, or whether a character-sheet LoRA (Turnaround) is breaking motion.
5. **The LookDev → Create handoff drops the "why", and direct References have no role labels.**
   - "Send to video" sets the opening frame (`sh.sketch`) and "Send as reference" appends the file to Create's tray,
     but the approved look's palette, lighting, materials, reference roles, and LoRA triggers do not travel as
     structured context.
   - In Create itself, `MediaTile` (`src/renderer/src/components/MediaEditor.jsx:7-30`) shows only a thumbnail,
     filename, and (for videos) Soft mouth. There is **no role picker** on reference pictures (`Create.jsx:1165-1181`)
     and **no role or note** on RefMods (`Create.jsx:1098-1123`), even though `prompter.js` already knows how to
     read `m.roleHint`. When you work directly with pictures + LoRAs + RefMods, Hermes has to guess what each file
     is for — and may duplicate a character's identity across a LoRA, a RefMod, and a face photo.
   - Shots with no previz and no LookDev frame (Text, Frames, Continue, RefMod-only References) need first-class
     Hermes briefs rather than a stripped-down previz template.
6. **Hermes vision support is silent.**
   - `hermesacp.js:188,208` checks `promptCapabilities.image` and silently sends zero pictures if the user's chosen
     Hermes model is text-only.
7. **Approval and the overnight queue drop Hermes context and aren't pre-checked.**
   - `cleanForm` (`createform.js:15`) and `requestOfForm` (`createsetups.js:25`) keep `previs` and `softMouth`, but
     strip `roleHint` — and would strip picture roles, RefMod notes, and the Shot Look Brief unless extended.
   - `RenderQueue.startApproved` (`renderqueue.js:523-548,859`) replays `item.form` through `generatePreviews`, but
     unlike Muse Director mode it has **no up-front preflight** (`OvernightQueue.jsx:371`), so missing files, heavy
     LoRA stacks, or an offline Hermes writer are only discovered mid-run.
   - `studio.enhanceAsked` (`studio.js:518-533`) re-runs the writer on **every** `generatePreviews` call — including
     a **Retry** (`renderqueue.js:724-747`) — so a retried shot could render with different wording than its first
     attempt, and an invalid rewrite that drops a `<d>` line or `<RefMod N>` isn't checked before rendering.

---

## 3. Design principles

- **Optional media, adaptive direction:** Hermes never requires a previz video or a LookDev image in Create. It
  directs from whatever anchors exist — words, LoRAs, RefMods, frames, clips, or sound — and fills the rest from the
  film's lookbook, Cinema setups, and the shot's settings.
- **One Shot Look Brief across both stages:** A single structured manifest (labels, roles, full LoRA stack, Look DNA,
  craft settings, locks) is built once and shared by LookDev, Create, and the render queue.
- **Every reference and LoRA gets one clear job:** Each picture, clip, sound, LoRA, and RefMod has a declared role
  and strength. When two inputs disagree, an explicit precedence rule decides who wins.
- **Hermes directs; deterministic code compiles:** Hermes returns structured JSON. Existing pure helpers
  (`prompter.js` `assemble`, `setuptext.js` `withSetups`, `camera.js` `withCamera`, `beats.js` `withBeats`) plus a
  deterministic trigger-word ledger own section layout, tags, and trigger phrases so nothing drifts.
- **Propose, never silently overwrite:** Every Hermes rewrite (and any suggested LoRA weight change) is shown as a
  diff with **Use / Dismiss / Undo**, plus optional variants.

---

## 4. The shared contract: the Shot Look Brief (`lookbrief.js`)

Introduce a pure, tested module `src/service/lookbrief.js` that both stages build and read:

```json
{
  "version": 2,
  "engine": "h3",
  "variant": "h3",
  "mode": "reference",
  "film": {
    "aspect": "16:9",
    "lookNotes": "rainy naturalism",
    "lookbook": { "palette": "...", "lighting": "...", "lens": "...", "texture": "..." }
  },
  "anchors": {
    "hasPreviz": false,
    "hasLookdev": false,
    "hasCast": true,
    "hasAudio": false,
    "hasRefmods": true,
    "hasKeyframes": false
  },
  "pictures": [
    { "tag": "<Picture 1>", "file": "...", "role": "auto | previz_frame | look_frame | first_frame | last_frame | keyframe | face | wardrobe | environment | prop | light_palette | style", "label": "Mara — yellow raincoat", "subject": 1, "provenance": null }
  ],
  "videos": [],
  "audios": [],
  "cast": { "lead": "Mara", "placeholder": "{char}", "with": ["Elias"], "way": "lora | refmod | pictures | words" },
  "loras": [
    { "name": "mara_h3.safetensors", "source": "character", "category": "character", "strength": 0.8, "triggers": ["mara"], "worksInModes": ["text", "frames", "reference"] },
    { "name": "camera_motion_h3.safetensors", "source": "shot", "category": "camera", "strength": 0.9, "triggers": ["camera motion"], "placement": "start", "worksInModes": ["text", "frames", "reference"] },
    { "name": "rain_noir_h3.safetensors", "source": "shot", "category": "style", "strength": 0.7, "triggers": [], "worksInModes": ["text", "frames", "reference"] }
  ],
  "refmods": [{ "tag": "<RefMod 1>", "name": "places/bus_stop", "source": "shot", "role": "auto | character | place | voice | style | prop", "note": "Roadside shelter and street layout", "strength": 1, "copies": 1, "retention": "full | partial | style" }],
  "subjects": [
    { "tag": "<Subject 1>", "name": "Mara", "identityFrom": "{char} (character LoRA)", "traitsFrom": ["<Picture 1>: wardrobe only"], "excluded": ["<Picture 1>: backdrop, pose, lighting"] },
    { "tag": "<Subject 2>", "name": "Bus stop", "identityFrom": "<RefMod 1>", "traitsFrom": [], "excluded": [] }
  ],
  "keyframes": null,
  "craft": {
    "seconds": 6,
    "camera": { "size": "medium", "angle": "eye-level", "movement": "arc", "pace": "slow" },
    "cinema": [{ "id": "sodium-vapor", "label": "Sodium vapor", "snippet": "..." }],
    "motionStyle": "live_action",
    "beats": [],
    "intent": null,
    "locks": { "character_identity": true, "wardrobe": true, "look": true, "loras": true },
    "voiceLine": null,
    "overlapFrames": 22,
    "enhanceStrength": "full"
  },
  "lookDna": { "palette": ["#1b2430", "#d99a2b"], "lighting": "...", "materials": "...", "summary": "..." },
  "note": "Keep her raincoat dripping; camera stays on the street side."
}
```

### Adaptive precedence matrix (with fallbacks when media is absent)

| Aspect | When the anchor is attached | When it is not attached (fallback) |
|---|---|---|
| Camera path, speed, framing, blocking | Guiding/previz `<Video N>` leads; structured Camera pick and Camera LoRA refine it | Structured Camera pick + Cinema camera setups + Camera/Motion LoRAs + timed beats |
| Faces, hair, age, build | Character LoRA (`{char}`) → character RefMod (`<RefMod 1>`) → dedicated face picture (in that priority order); never re-described in prose | Character bible words (`about`, `look`) or plain-words cast description |
| Voice & spoken words | Voice/audio `<Audio N>` → RefMod with baked voice → character `voiceNote`; exact words in `<d>[Language] …</d>` + timed beats | Written `<d>` lines with H3's own fitting voice + `overall_soundscape` + `non_diegetic_music` (or `N/A`) |
| Location & props | Dedicated environment/prop `<Picture N>` or place/prop `<RefMod N>` | Film/scene location notes + positive physical description |
| Surfaces, lighting, palette, grain | Approved LookDev `<Picture N>`, else a `light_palette` / `style` `<Picture N>` + Style LoRA + film lookbook + Cinema setups | Film lookbook + Cinema setups + Style LoRA + positive physical description |
| Duplicate identity anchors | **One identity winner per person** (LoRA > RefMod > face photo). Extra photos of the same person are dropped from `subject_definitions` or narrowed to one attribute (e.g. hairstyle or outfit) | Not applicable |
| Body mechanics & motion quality | Motion style + per-beat Motion principles + Motion/Physics LoRAs | Same — always directed from `motion_style` and the action |
| Grey viewport shading / mannequins | Explicitly discarded — never copied into subjects or look | Not applicable |

---

## 5. Stage 1 — LookDev: "Direct the Look" (Previz still → Photoreal keyframe)

### 5.1 UI changes in `LookDev.jsx`

1. **Reference role chips on every extra tile.** Under `<Picture 2>`, `<Picture 3>`, … add a small role picker:
   `Auto (Hermes decides)` · `Face / identity` · `Wardrobe` · `Environment` · `Prop` · `Light & palette` · `Style`.
   Saved on the beat as `record.refRoles`. When set to `Auto`, Hermes proposes the role and the chip updates for
   one-click confirmation. `<Picture 1>` can be a Blender render, the app's 3D-blockout storyboard frame
   (`useStoryboardFrame`), or any sketch/photo you want to repaint.
2. **Optional Director's note in Step 2.** A single line above the prompt box:
   *"Optional note — e.g. 'wet asphalt, warm tungsten inside the shelter, keep the yellow raincoat'"*.
3. **"Write the look prompt with Hermes" (plus auto-brief).** When a new `<Picture 1>` is uploaded and no custom
   prompt exists yet, offer a one-click (or auto-run) brief. "Refine the prompt" remains for second passes that
   respect the current draft and the note.
4. **Diff, Undo, and 3 Variants** (reusing `PromptDiff` from `Compare.jsx` and `CraftKit.jsx`'s variant pattern):
   - **Faithful to previz** — strict composition & staging lock, natural materials.
   - **Cinematic light** — stronger key/rim motivation, depth, atmosphere.
   - **Texture & lens** — skin/fabric micro-detail, film stock, depth of field.
5. **"Lock look across this shot / scene."** Copies the approved beat's Look DNA, lookbook settings, shared
   character/environment references, and look LoRAs to sibling beats (leaving each beat's `<Picture 1>` untouched).

### 5.2 Multi-LoRA handling in LookDev

- **Right family for the stage:** LookDev's tray uses `family="h3image"` (`LookDev.jsx:510`), while Create's video
  tray uses `family="h3"` (`civitai.js:24-27`). Hermes receives only the LoRAs attached to the current beat/stage,
  and the UI warns if a video-only or image-only LoRA is picked for the wrong family.
- **Stacked image LoRAs (character + look + material):** Hermes gets every attached H3 Image LoRA's name, strength,
  category, and trigger words (`prefs.triggers || civitai.trainedWords`, honouring `prefs.autoTrigger`).
- **Division of labour:** A style LoRA supplies the rendering style/grade — Hermes sets scene, faces, light, and
  palette *around* it and never re-describes or contradicts it. A character LoRA supplies identity — Hermes never
  fights it with conflicting face/hair prose.

### 5.3 What Hermes receives & returns

- **All attached pictures**, not just six: `<Picture 1>` first, then every reference (up to 16; for tighter vision
  contexts, `<Picture 1>` full-size plus labelled contact sheets of the remaining references).
- **Scene & beat direction:** heading, time of day, action, camera, expression/performance, `secondary_motion`.
- **Film look & craft:** `film.look.notes`, populated `lookbook` fields, structured `beat.cinema` setups, and the
  stacked H3 Image LoRAs with strengths and triggers.
- **Continuity anchor (optional):** the previously approved beat's frame in the same shot.
- **Writer capability flag:** `hermesTurn` reports `picturesSent`; if the Hermes model is text-only, LookDev warns
  clearly and offers a vision-capable local model, Claude, or ChatGPT.

Hermes answers structured JSON:

```json
{
  "look_summary": "One paragraph of Look DNA: palette, light, materials, mood.",
  "ref_roles": [{ "tag": "<Picture 2>", "role": "face", "subject": "Mara" }],
  "prompt": "The H3 Image edit prompt (<220 words).",
  "palette": ["#..."],
  "lighting": "Key / fill / practical sources.",
  "materials": "Skin, fabric, wet surfaces, atmosphere.",
  "lora_notes": [{ "name": "...", "role": "what this LoRA supplies" }],
  "continuity_warnings": []
}
```

A pure post-pass in `lookdev.js` then:
1. Ensures `<Picture 1>`'s composition/camera/staging lock and "do not copy grey viewport materials" clause exist.
2. Verifies every active LoRA trigger word is present verbatim, and re-applies `withSetups(prompt, beat.cinema)`.
3. Lints the result: every attached `<Picture N>` has a job, no negative-prompt lists, no real people/artist/franchise
   names, no viewport/clay leakage.
4. Saves `record.lookDna` and `record.promptHistory` (for Undo) alongside `record.prompt`.

---

## 6. Stage 2 — Create: "Enhance with Hermes" for any mode and media mix

### 6.1 Fix the media plumbing first

- In `Create.jsx:398`, keep `previs: true` and `roleHint` on media items in `request`.
- Update `isPrevis` handling (`m.previs || isPrevis(m.file)`) in `prompter.js` so uploaded Blender previz clips get
  `PREVIS_RULE` even outside the app's `previs/` folder.
- Compute the previz's **actual** `<Video N>` tag from per-kind numbering (as `storybuilder-ref2va.js:295-302` does)
  and pass it to `previzrewrite.js` instead of assuming `<Video 1>`.
- Tag LookDev arrivals (`incomingLookdev`, `useImage`) with `roleHint: 'approved look development frame …'` and carry
  the beat's `lookDna` into Create's context.
- Show "Rewrite from previs" only when a previz is actually attached; keep **"Enhance with Hermes"** available in
  **every** mode and media combination, including empty Text shots.
- **Reference role chips in Create's media tray:** Use `MediaTile`'s existing `extra` slot (`MediaEditor.jsx:24`,
  next to Soft mouth) to add a compact role picker on every attached picture in References mode:
  `Auto (Hermes decides)` · `Face / identity` · `Wardrobe` · `Environment` · `Prop` · `Light & palette` · `Style`.
  Store it on the media item (`m.role`) and pass it through as `m.roleHint`, which `prompter.js:320-324,415`
  already includes in both the writer's label list and the vision image plan. When set to `Auto`, Hermes fills it
  from what it sees and the user can correct it in one click.
- **RefMod role & note in Create's RefMod tray** (`Create.jsx:1098-1123`): Add an optional role picker
  (`Character` · `Place` · `Voice` · `Style` · `Prop`) and a short note (e.g. *"Roadside shelter and street
  layout"*), saved on each `form.refmods` entry and passed into the Shot Look Brief so Hermes knows what
  `<RefMod N>` supplies without guessing from the filename. Pre-fill the note from the RefMod's saved
  `subjectHint` / character bible where available.

### 6.2 Adaptive behaviour by mode and media mix

`enhanceVideoPrompt` (unifying `promptenhance.js` and `previzrewrite.js`) chooses its strategy from `mode`,
`engine`, and `anchors` — never assuming a previz or LookDev frame exists:

| Mode / media combination | What Hermes writes |
|---|---|
| **Text (no media)** | The full shot from the idea, cast bible, Cinema setups, and active LoRAs: style, staging, action, camera, natural body motion, soundscape, and music. Emits **zero** `<Picture>` / `<Video>` / `<Audio>` tags. |
| **First / last frame (1–2 pictures)** | H3 I2VA / FL2VA `opening` → `motion` → `ending` (`FIRST_FRAME_LINE` / `firstLastLine`). Respects the fixed frame's look (whether a LookDev frame, sketch, or photo) and directs what *changes*: body motion, camera move, light shift, physics, and sound. With two frames, explains how poses, objects, camera, and light travel from first to last without a cut. |
| **Keyframes (2–6 pictures)** | One continuous take anchored at the chosen frame positions (`H3Keyframes`, `plan.js:240`). Hermes writes the physical transitions and camera path connecting each keyframe. |
| **References: LookDev stills + guiding video + audio** | Full six-section Ref2VA prompt: guiding `<Video N>` owns camera path & blocking; LookDev `<Picture N>` owns materials, lighting & palette; `<Audio N>` owns voice/soundtrack; timed beats direct body mechanics. |
| **References: guiding video only (no LookDev)** | Guiding `<Video N>` owns camera & blocking only; look comes from the film lookbook, Cinema setups, Style LoRAs, and positive prose. |
| **References: LookDev / cast / place pictures only (no video)** | Pictures own identity, wardrobe, props, and/or look; camera move and blocking come from the structured Camera pick, Camera LoRAs, Cinema setups, and timed beats. |
| **References: ref pictures + LoRAs + RefMods (no LookDev, video, or audio)** | Full six-section Ref2VA prompt. Pictures, RefMods, and LoRAs each get one non-overlapping job (identity, place, wardrobe, prop, style, camera, motion); camera and sound come from the Camera pick, beats, Cinema setups, and prose. See the worked scenario in §6.4. |
| **References: RefMods only (no media files)** | Supported by `plan.js:157`. `<RefMod N>` supplies identity (and voice if baked in); Hermes writes the place, light, camera, action, and sound from scratch, defining each subject from its `<RefMod N>`. |
| **Continue a video (1 source clip ± end frame)** | Opens holding the source clip's closing arrangement, respects `overlapFrames`, and directs only the new action, camera, physics, and sound; if an end picture is attached, lands cleanly on it. |

**How `{char}` resolves in this setup:** At graph build time, `{char}` is replaced by node `903 StringReplace` with
either the character LoRA's trigger word (node `1002`, e.g. `t3ss4`) or a RefMod character's name (node `1004`,
e.g. `Maya`). Hermes always writes `{char}` for the picked lead character and never describes their face, hair, age,
or voice (`CHARACTER_RULE`, `lint.js:254-257`).

**Engine dialects:**
- **MiniMax H3 & Pika H3 Flex:** `<Picture N>`, `<Video N>`, `<Audio N>`, `{char}`, `<Subject N>`, `<RefMod N>`,
  MiniMax's H3 guide (`h3guide.js`), LoRAs, and RefMods.
- **Seedance 2.5 (`seedwriter.js`):** Plain sentences with `@image1`, `@video1`, `@audio1` (including auto-attached
  character bible pictures and voice line), one role + exclusion line per reference, no LoRAs or RefMods.
- **LTX 2.5 (`ltx.js`):** Text and First/last frame only, written as one plain paragraph; no character LoRAs,
  RefMods, or voice lines in Create.

### 6.3 Multi-LoRA & RefMod orchestration

This is what makes stacked LoRAs reliable instead of fragile:

1. **Assemble the complete LoRA stack for the shot.**
   Collect every LoRA H3 will actually load (`plan.js:223,228`), in load order:
   - **Pika adapter** (`variant === 'pika'`): `PIKA_LORA[mode.model]` at strength 1 (fixed six-step schedule).
   - **Character stack:** `character.lora` at `character.strength`, plus `character.models.h3.loras` (bible outfit/style LoRAs).
   - **Shot stack:** `extraLoras` with their per-shot strengths (0–1.5).

2. **Classify each LoRA's job.**
   Tag every LoRA in the brief as `character`, `style`, `motion`, `camera`, `physics`, `effect`, `speed`, or `tool`,
   using Civitai tags (`civitai.js:47-57`), `recommended.js` metadata, and folder/file names. Hermes uses that job to
   decide what *not* to over-describe (e.g. don't write prose fighting a Style LoRA, and do write explicit physical
   collisions when Spatial Physics is active).

3. **Deterministic trigger-word ledger.**
   Before Hermes runs, collect every active LoRA's trigger phrases and placement rules:
   - User preferences first (`prefs.triggers`, `prefs.autoTrigger`), then Civitai `trainedWords`, then
     `recommended.js` (`trigger` + `how`, e.g. *"Start the prompt with 'camera motion'"* or
     *"Picture 1 Tr@nsf0rmation into Picture 2"*).
   - Hermes is told which phrases must appear and where; after it answers, code verifies every required trigger
     survives **verbatim** and re-inserts any dropped phrase in its required position (`[Shot 1]` opening or prompt
     head, matching `Create.jsx:639`).

4. **Stacking & conflict guardrails (Hermes + `preflight.js`).**
   - **True stack count:** Count character + bible + Pika + shot LoRAs together. Keep `preflight.js`'s warning when
     more than 4 shot LoRAs are stacked (`preflight.js:44`), and add a total-stack note when character + shot LoRAs
     exceed 4 active adapters, suggesting which one to drop or lower.
   - **Mode compatibility:** Warn when a LoRA is used outside its tested modes (`recommended.js` `works`), e.g.
     *Natural Face Speech*, *Head-mounted FPV*, *360° Orbit*, or *Transformation* on a References shot.
   - **Purpose mismatch:** Warn if a utility/sheet LoRA such as *Turnaround* (`use: 'turnaround'`) is attached to a
     normal motion shot, since it breaks motion.
   - **Directional clashes:** Flag contradictions before rendering — e.g. *Head-mounted FPV* vs a locked static
     camera; *360° Orbit* vs a guiding video that pushes in; two competing Style LoRAs vs the film lookbook.
   - **Strength suggestions:** When a tested LoRA is far outside its recommended range (e.g. Spatial Physics above
     0.5, Camera Motion below 0.8, Natural Face Speech outside 0.6–0.8), Hermes can propose a new weight in the
     diff — applied only if the user accepts.

5. **RefMods + LoRAs together.**
   - Keep `<RefMod N>` numbering aligned with `plan.js:145-160` (a RefMod character takes slot 1 / `<RefMod 1>`;
     up to 8 total, or 7 alongside a RefMod character).
   - Honour the global `retention` setting (`Full` 1 / `Partial` 0.7 / `Style` 0.4) and per-RefMod strength.
   - Let the RefMod own identity and voice while Style/Motion LoRAs shape look and movement; preserve every
     `{char}` and `<RefMod N>` tag in the rewritten prompt.

### 6.4 Worked scenario: Refs + LoRAs + RefMods, with no LookDev, previz, or audio

This is the exact case where you attach **reference pictures**, pick **multiple LoRAs**, and add **RefMods**, but
upload **no LookDev images, no previz/guiding video, and no audio**.

**Example setup in Create (References mode, MiniMax H3, 5 s):**
- **Character:** Mara — H3 character LoRA `mara_h3.safetensors` at 0.8 (trigger `mara`).
- **Extra LoRAs:** `camera_motion` at 0.9 (trigger `camera motion`) + `rain_noir` style LoRA at 0.7.
- **RefMod:** `places/bus_stop` at 1.0 → becomes `<RefMod 1>` (because Mara uses a LoRA, not a RefMod, so no
  character RefMod takes slot 1).
- **Reference pictures:** `<Picture 1>` = Mara's yellow raincoat outfit photo; `<Picture 2>` = a vintage bus ticket
  prop close-up. (If you also dropped Mara's face photo, see the deduplication rule below.)
- **Camera pick:** Medium shot, eye level, slow dolly in. **Beats:** 0–2 s she waits under the shelter; 2–5 s a bus
  arrives and she steps forward. **Cinema:** Kodak Portra 800 + sodium-vapor practicals. **Audio / LookDev / Previz:**
  none.

**How Hermes divides the jobs (one owner per aspect, no overlap):**

| Aspect | Owner in this shot | What Hermes does |
|---|---|---|
| Mara's face, hair, body, voice | **Mara's character LoRA** via `{char}` (graph swaps in `mara`) | Never describes her face, hair, age, or voice in prose. If a separate face photo of Mara was also attached, flags it as redundant with the LoRA and either drops it from `subject_definitions` or assigns it one narrow extra job (e.g. a specific hairstyle for this scene) instead of creating a second competing person subject. |
| Mara's outfit in this scene | **`<Picture 1>`** (raincoat photo) | Defines the yellow raincoat as part of `<Subject 1>`'s wardrobe (`attribute_transfer` / `partially_preserved`), taking only the coat — never the photo's background, pose, or lighting. |
| The bus stop location & layout | **`<RefMod 1>`** (`places/bus_stop`) | Defines the shelter, bench, and street layout as `<Subject 2>` from `<RefMod 1>`, kept `fully_preserved`. |
| The bus ticket prop | **`<Picture 2>`** | Defines `<Subject 3>`, the vintage bus ticket Mara holds, kept `fully_preserved`. |
| Visual style, palette, grain | **`rain_noir` LoRA + Cinema setups + lookbook** | Keeps `rain_noir`'s trigger words; adds Portra 800 grain and sodium-vapor practicals around the LoRA without re-describing the grade the LoRA already supplies. |
| Camera move & framing | **Camera pick + `camera_motion` LoRA + beats** | Opens with `camera motion`, keeps the compiled *"Medium shot, at eye level, slow dolly in"* sentence, and directs one continuous dolly-in as the bus arrives (no `<Video N>` needed). |
| Body motion & physics | **Motion style (`live_action`) + Motion principles** | Weight shifting on wet pavement, rain dripping from the coat hem, breath fogging, eyeline leading the head turn toward the arriving bus. |
| Speech & sound (no audio file) | **Written `<d>` lines + `overall_soundscape` + `non_diegetic_music`** | Spoken words sit in `<d>[English] …</d>` after `Mara (S1)` (using the character's `voiceNote`, or a baked RefMod voice if a RefMod character led). Soundscape carries rain on the shelter roof, distant traffic, and the bus air-brake hiss; music is `N/A` unless chosen. |

**What Hermes returns (six-section Ref2VA shape, assembled by `prompter.js`):**

```text
subject_definitions:
<Subject 1> is {char}, wearing the yellow raincoat from <Picture 1> and holding the vintage bus ticket from <Picture 2>.
<Subject 2> is the roadside bus stop from <RefMod 1>.
<Subject 3> is the vintage bus ticket from <Picture 2>.

summary:
[reference generation] A rainy night at the bus stop: {char} waits in her yellow raincoat, then steps forward as the bus arrives. {char}'s LoRA supplies her identity; <Picture 1> supplies the raincoat; <RefMod 1> supplies the bus stop; <Picture 2> supplies the ticket.

retention_analysis:
<Subject 1> (appears in [Shot 1]): partially_preserved - {char}'s identity and the <Picture 1> raincoat stay the same; pose and background from <Picture 1> are not kept.
<Subject 2> (appears in [Shot 1]): fully_preserved - the <RefMod 1> shelter and street layout stay the same.
<Subject 3> (appears in [Shot 1]): fully_preserved - the <Picture 2> ticket design stays the same.

detailed_description:
Live-action, shot on Kodak Portra 800 with visible grain under sodium-vapor shelter light.
[Shot 1] Medium shot, at eye level, slow dolly in. camera motion. Night rain ... {char} (S1) ... says: <d>[English] ...</d>

overall_soundscape:
Rain patters on the metal shelter roof, tyres hiss on wet asphalt, and a bus air brake sighs as it pulls in.

non_diegetic_music:
N/A
```

**Guardrails that run automatically in this case:**
- Zero `<Video N>` or `<Audio N>` tags appear anywhere (so `lintPrompt` raises no `reference-missing` errors).
- Every attached picture and RefMod is named at least once (`reference-unused` check) and every `<Subject N>` used in
  `[Shot 1]` is defined (`subject-undefined` check).
- A person-photo's backdrop is never kept (`reference-keeps-place` check).
- All three LoRAs' triggers (`mara` via `{char}`, `camera motion`, and `rain_noir`'s trigger) survive verbatim, and
  the full stack count is 3 — under the >4 heavy-stacking warning.

### 6.5 Two places the video pass runs

1. **Interactive "Enhance with Hermes" in `Create.jsx`:**
   - Available in all modes, with or without media.
   - Returns `{ prompt, reply, refMap, loraNotes, warnings, missing }` and displays a `PromptDiff` with **Use this
     prompt / Dismiss**, running `lintPrompt` (and `dropped()` from `filmcraft.js`) before touching `form.prompt`.
2. **Queue-safe render-time pass in `studio.enhanceAsked`:**
   - When `form.enhance` is on, the render queue passes the **approved** Shot Look Brief to Hermes, including the
     compiled camera sentence and beats block so its prose agrees with `withCamera` / `withBeats`.
   - The user's approved words stay in `plan.asked.prompt`; a validated enhanced version is labelled **"As rendered"**
     and cached on the queue item so retries and resumes never re-write it.
   - If Hermes is unavailable, times out, or breaks an invariant (dropped dialogue, tag, or LoRA trigger), the shot
     renders with the approved prompt as written and a job note — the night never stalls. Full contract in §7.

---

## 7. Edit → Approve → Render overnight

Your workflow: **edit every shot in Create, approve each setup, then start Render queue → Approved overnight.**
The rules below make that batch predictable at 3 AM.

### 7.1 What "Approve setup" locks

Clicking **Approve setup** (or **Approve whole scene**) in Create (`Create.jsx:247-275` → `createsetups.js`) saves a
versioned snapshot in `data/create-setups/<filmId>.json`. Alongside today's `form`, `runKey`, and `version`, the
snapshot now stores:

- **The Shot Look Brief:** picture roles (`m.role` / `roleHint`), LookDev provenance and Look DNA, RefMod roles and
  notes, the full LoRA stack with its trigger ledger, Cinema setups, structured Camera, timed beats, and Shot
  Contract (`intent` / `locks`).
- **The enhancement policy for this shot:** `approved` (render the approved text as-is) or `enhanceAtRender`
  (`light` / `full`, with the brief Hermes must follow).

`cleanForm` (`createform.js:15`), `requestOfForm`, and `refsOfForm` (`createsetups.js:18-48`) are extended to keep
`role`, `roleHint`, `previs`, RefMod metadata, and `lookBrief` (within the existing 256 KB snapshot cap). Editing
**anything** in the brief or form flips the shot's gate to **`stale`** (`createsetups.js:175-179`), so it cannot
join "Approved overnight" until you click **Re-approve setup**. Withdrawing approval mid-run is still honoured
before each shot starts (`createsetups.js:224-228`).

### 7.2 Two ways Hermes works with the overnight queue

| Policy | When Hermes runs | What renders overnight |
|---|---|---|
| **Enhance before approval** *(recommended default)* | While you edit: you press **Enhance with Hermes**, review the `PromptDiff`, accept it into `form.prompt`, then approve. | The **exact approved text**, deterministically. No LLM calls at night, no GPU/VRAM contention with H3, and no wording surprises in the morning. |
| **Enhance at render time** *(opt-in per shot)* | Just before that shot's preview pass in `generatePreviews` (`studio.js:555`). | Hermes enhances the **locked approved brief** (never the live form). Your approved words stay in `plan.asked.prompt`; the validated rewrite shows as **"As rendered"**. |

A queue-level toggle in **Approved overnight** lets you switch every picked shot to *"Render approved text only"*
for the night without re-approving each shot.

### 7.3 Overnight safety rules (unattended rendering)

1. **Invariant gate before any overnight rewrite is used.**
   After Hermes answers, code checks the candidate against the approved prompt before accepting it:
   - Zero new blocking findings from `lintPrompt` (`lint.js`).
   - Nothing lost in `dropped()` (`filmcraft.js:152-158`): every `<d>…</d>` line, `{char}`, `<Picture N>`,
     `<Video N>`, `<Audio N>`, `<Subject N>`, and `<RefMod N>` tag survives.
   - Every LoRA trigger in the ledger survives verbatim and in its required position.
   - No `<Video>` / `<Audio>` tags invented when none are attached.
   If any check fails, the rewrite is **rejected** and the approved prompt renders instead.
2. **Enhance once, cache for the whole night.**
   On the first attempt, the result (`item.enhancedPrompt`, `item.enhanceStatus: 'enhanced' | 'fallback'`,
   `item.enhanceNote`) is written to the queue's recovery file (`renderqueue.js:67-75`). **Resume** after an app
   restart and **Retry failed** (`renderqueue.js:706-747`) reuse that cached text — a retried shot always renders
   the same words as its first attempt.
3. **Bounded time & non-blocking fallback.**
   A writer timeout (shorter than the 3-hour render cap) or an offline/malformed Hermes answer records a fallback
   note and immediately renders the approved prompt. Existing queue protections stay unchanged: errors skip ahead,
   20-minute stall cancellation (`STALL_MS`), 3-hour job cap, and cloud GPU shutdown at the end (`onEnd`).
4. **GPU & VRAM courtesy.**
   If render-time enhancement uses the local writer while ComfyUI is rendering, it stays on CPU
   (`cpuOptions(gpuBusy)`, `prompter.js:62`) and unloads right after writing (`keep_alive: 0`). Hermes runs headless
   over ACP with no MCP servers and auto-declines any out-of-band tool/shell permission prompt (`hermesacp.js:146-155`).

### 7.4 Pre-night check & morning review in `OvernightQueue.jsx`

- **"Check approved shots" before Start** (bringing Approved mode up to parity with Muse Director's preflight):
  - Confirms every picked shot is `approved` (not `stale` or `draft`) and lists skipped shots with the reason.
  - Runs `preflight` + `lookbrief` checks across all picked shots: missing files, unknown LoRAs/RefMods, total LoRA
    stack >4, mode/purpose clashes, speech longer than the shot or beat, unused references, or backdrop leaks.
  - If any shot uses *Enhance at render time*, pings the chosen writer (Hermes / Ollama / OpenAI-compatible) up
    front and warns before the night starts if it isn't answering.
  - Shows total estimated time (`estimate()`) and one up-front spend confirmation if any picked shot uses Seedance.
- **Clear per-shot badges & live status:**
  - Picker chip: `Approved text` or `Hermes · Full` / `Hermes · Light`.
  - Live row status: `Briefing…` → `Rendering…` → `Finishing…` → `Done`, with a final chip `Hermes enhanced` or
    `Approved text (enhancer fallback)`.
- **Morning report:**
  - Summary of shots completed, failed (with one-click **Retry failed** using the cached brief/prompt), and any
    enhancer fallbacks or warnings.
  - Per-shot **"As approved vs As rendered"** `PromptDiff` viewer, so you can inspect exactly what Hermes added
    overnight before picking takes or running the final/upscale pass.

---

## 8. Creative additions that make this feel like a studio

1. **Look DNA card (visual continuity at a glance).**
   Under the approved LookDev frame and on Create's "Your shot" card, show 4–5 colour swatches, key-light
   description, lens/grain, and surface notes — usable even if the shot itself uses no LookDev image.
2. **Pre-flight "Script Supervisor + LoRA Harmony" check.**
   Combine `continuityCheck` (`filmcraft.js`), `preflight.js`, and the Shot Look Brief to surface plain-language
   warnings before GPU time is spent:
   - *"Your guiding video is a bright noon exterior, but `<Picture 1>` is a night interior — Hermes will keep the
     night lighting and take only the camera move."*
   - *"You have 5 active LoRAs (character + 4 shot LoRAs). Camera Motion and 360° Orbit both steer the camera — keep
     one."*
   - *"`<Picture 3>` (an unused prop) isn't mentioned in the prompt — give it a job or remove it."*
3. **"From your shelf" stack suggestions.**
   Using your installed LoRAs' Civitai descriptions and preview prompts, Hermes can suggest a balanced 2–4 LoRA stack
   for a new shot (e.g. *"Mara's character LoRA at 0.8 + Camera Motion at 0.9 + Rain Noir at 0.6"*), explaining what
   each adds and never downloading or attaching anything without your click.
4. **Multi-beat keyframe anchoring.**
   When a shot has 2–6 approved LookDev beat frames, offer a one-take **Keyframes** handoff (`H3Keyframes`): Hermes
   writes the transitions between approved frames at their exact frame positions so the whole shot holds one look.
5. **Scene-wide batch briefs.**
   In LookDev's Progress view, select a scene's beats → **Brief all with Hermes**: each beat gets a prompt from its
   own Blender frame plus the scene's locked Look DNA, shared references, and LoRA stack.

---

## 9. Implementation map

| Area | Files | What changes |
|---|---|---|
| Shared brief | `src/service/lookbrief.js` (new) | Build media labels/roles, adaptive fallbacks, `subjects` merge map (one identity winner per person, attribute-only photo borrowing, backdrop exclusions), full LoRA stack (character + bible + Pika + shot), trigger ledger, RefMod roles/notes, Look DNA, and precedence rules. Pure and unit-tested. |
| LookDev service | `src/service/lookdev.js` | Expand `refinePrompt` (keep IPC name, add `{ note, variants, lockScope }`); lift the 6-image cap with contact-sheet fallback; pass cinema + lookbook + ref roles + stacked H3 Image LoRAs; return diff/variants/lookDna; store prompt history. |
| Video prompt pass | `src/service/promptenhance.js`, `src/service/previzrewrite.js` | Unify into an adaptive pass keyed by `mode`, `engine`, and `anchors`; accept media frames, audio metadata, beats, cinema, full LoRA stack, RefMods, intent/locks; return `{ prompt, reply, refMap, loraNotes, warnings, missing }`. |
| LoRA metadata & checks | `src/service/civitai.js`, `src/service/recommended.js`, `src/service/bible.js`, `src/service/preflight.js` | Expose LoRA category, tested modes, placement hints, and recommended strength ranges; extend `preflight` to count the full stack and flag mode/purpose clashes. |
| Previz detection | `src/service/staging.js`, `src/service/prompter.js` | Honour `m.previs` alongside the `/previs/` path check; use real `<Video N>` numbering; keep zero-media Text prompts free of reference tags. |
| Approval snapshots | `src/service/createform.js`, `src/service/createsetups.js` | Keep `role`, `roleHint`, RefMod role/note, and the Shot Look Brief in `cleanForm`, `requestOfForm`, and `refsOfForm`; include the brief hash in `setupKey` / approval `version`. |
| Render pipeline & queue | `src/service/studio.js`, `src/service/renderqueue.js` | Pass the approved Shot Look Brief + compiled camera/beats context into `promptEnhance` inside `enhanceAsked`; enforce the invariant gate (`lintPrompt` + `dropped` + trigger ledger); cache `enhancedPrompt` on the queue item across resume/retry; keep non-blocking fallback and `plan.asked.prompt`. |
| Hermes transport | `src/service/hermesacp.js`, `src/service/harness.js` | Return/emit `picturesSent` so callers warn when the chosen Hermes model is text-only. |
| Preload & IPC | `src/preload/index.js`, `src/main/index.js` | Extend `lookdev:refinePrompt` options and `prompt:enhance` / `prompt:previzRewrite` payloads; add `renderQueue:preflightApproved` and `lookdev:briefShot`. |
| LookDev UI | `src/renderer/src/components/LookDev.jsx` | Role chips, Director's note, Write/Refine with Hermes, `PromptDiff` + Undo + 3 variants, Look DNA card, "Lock across shot/scene". |
| Create UI | `src/renderer/src/components/Create.jsx`, `src/renderer/src/components/MediaEditor.jsx` | Preserve `previs`/`roleHint`/`role` in `request`; add picture role chips in `MediaTile`'s `extra` slot and role + note on RefMod chips; attach LookDev provenance; always-available "Enhance with Hermes" diff + LoRA/stack warnings; show LoRA stack summary and enhancement policy on the shot card. |
| Overnight queue UI | `src/renderer/src/components/OvernightQueue.jsx` | Pre-night check for Approved mode, per-shot `Approved text` / `Hermes` badges, live `Briefing…` status, morning fallback summary, and "As approved vs As rendered" `PromptDiff` viewer. |

---

## 10. Phased delivery

### Phase 1 — Stop the blindness (small, high-impact fixes)
- Preserve `m.previs` and `roleHint` in Create's request, `cleanForm`, and `requestOfForm`; recognise uploaded
  Blender previz clips in `prompter.js`.
- Compute the real `<Video N>` index in "Rewrite from previs"; show that button only when a previz is attached.
- Pass the full LoRA stack + trigger ledger to `lookdev.refinePrompt` and `promptenhance`.
- Add `PromptDiff` + Undo to LookDev's "Refine the prompt"; surface Hermes's image capability.

### Phase 2 — LookDev auto-director
- Add `lookbrief.js`, reference role chips, Director's note, and all-reference vision input.
- Pass film lookbook, cinema setups, and stacked H3 Image LoRAs; store `lookDna` and prompt history.
- Add 3 look variants and "Lock look across shot/scene".

### Phase 3 — Adaptive multimodal video enhancement & LoRA orchestration
- Support every mode and media mix (Text, Frames, Keyframes, all References combinations, Continue) across H3,
  Seedance, and LTX dialects.
- Add picture role chips and RefMod role + note fields in Create, wired into `lookbrief.js`'s subject merge map
  (identity deduplication, attribute-only borrowing, backdrop exclusion).
- Extract guiding-video frames and audio metadata; unify `promptenhance.js` and `previzrewrite.js` around the Shot
  Look Brief and adaptive precedence matrix.
- Ship multi-LoRA classification, trigger-word verification, and full-stack/mode clash warnings in `preflight.js`.

### Phase 4 — Approval-locked overnight queue
- Snapshot the Shot Look Brief and enhancement policy on **Approve setup**; mark brief edits `stale` until re-approved.
- Enforce the overnight invariant gate, cache `enhancedPrompt` across resume/retry, and add bounded writer timeouts
  with fallback to the approved prompt.
- Add the Approved-mode pre-night check, per-shot badges, and the morning "As approved vs As rendered" diff report.

### Phase 5 — Scene-scale continuity & automation
- Look DNA card + scene-wide Script Supervisor & LoRA Harmony checks.
- "From your shelf" LoRA stack suggestions, multi-beat `H3Keyframes` handoff, and scene-wide batch briefs.

---

## 11. Verification plan

- **Unit tests (no GPU needed):**
  - Extend `test/lookdev.mjs`: role chips reach the writer, >6 refs are represented, cinema + lookbook + multiple
    H3 Image LoRA triggers survive, prompt history supports undo, text-only Hermes warns.
  - New `test/lookbrief.mjs`:
    - Per-kind `<Picture N>` / `<Video N>` / `<Audio N>` and `<RefMod N>` numbering (both LoRA-lead and RefMod-lead).
    - Adaptive fallbacks for every anchor combination (no previz, no LookDev, neither, RefMod-only).
    - Refs + LoRAs + RefMods with no LookDev/video/audio: one owner per aspect, duplicate face-photo deduplication,
      person-photo backdrop exclusion, and zero `<Video>`/`<Audio>` tags emitted.
    - Full LoRA stack assembly (Pika + character + bible + shot), trigger ledger placement, and LookDev → Create
      provenance handoff.
  - Extend `test/promptenhance.mjs`, `test/preflight.mjs`, `test/create-setups.mjs`, and `test/renderqueue.mjs`:
    - Text mode emits zero reference tags; Frames mode writes `opening`/`motion`/`ending`; Continue respects overlap.
    - Uploaded `m.previs = true` triggers `PREVIS_RULE` at the right `<Video N>`; video frames + form manifest reach
      the writer; dropped `<d>` lines or tags are caught; empty/failed Hermes answers fall back cleanly.
    - Approved snapshots keep picture roles, RefMod notes, and the brief hash; editing a role or LoRA after approval
      marks the setup `stale` and blocks `startApproved`.
    - Render-time enhancement runs once per queue item: a simulated crash/resume or `retry()` reuses the cached
      `enhancedPrompt`; an invariant-breaking rewrite (dropped `<d>`, `{char}`, `<RefMod N>`, or trigger) or writer
      timeout falls back to the approved prompt and still completes the item.
    - Stacked LoRAs keep every trigger verbatim; >4 total LoRAs, Frames-only LoRAs on References shots, and Turnaround
      on motion shots produce warnings.
  - Register new tests in `test/run-all.mjs` and `scripts/ci-linux.sh`.
- **Build & contract checks:** `npm run build` and `npm run test:all`; verify every new preload call has a matching
  `main/index.js` handler.
- **End-to-end scenarios:**
  1. **Full Blender pipeline:** Drop a Blender still + character face + environment photo into LookDev, let Hermes
     write the prompt with a style LoRA, generate and approve. Send to Create, attach the Blender guiding video and a
     voice recording, pick a camera move, two timed beats, and two H3 LoRAs, then press **Enhance with Hermes**.
     Confirm the diff keeps every `<d>` word, `{char}`, `<Picture 1>`, `<Video 1>`, `<Audio 1>`, LoRA trigger, and
     camera/beat direction, then hunt previews and verify "As rendered".
  2. **No-Blender pipeline:** Start a Text shot (no media) with a character and two stacked LoRAs, let Hermes write
     and enhance the prompt, and confirm no `<Picture>` / `<Video>` tags appear and both LoRAs' triggers survive.
  3. **RefMod-only pipeline:** Switch to References with a RefMod character and no attached files, let Hermes write
     the scene, camera, and sound, and confirm `<RefMod 1>` and `{char}` stay intact.
  4. **Refs + LoRAs + RefMods (no LookDev / previz / audio):** In References mode, pick a LoRA character, attach two
     reference pictures (wardrobe + prop) and a place RefMod, add a Style LoRA and Camera Motion LoRA, and pick a
     Camera move. Press **Enhance with Hermes** and confirm the six-section prompt names every picture and RefMod
     once, keeps all LoRA triggers, excludes the outfit photo's backdrop, and emits no `<Video>` or `<Audio>` tags.
  5. **Edit → Approve → Overnight:** Edit several shots (mixing *Enhance before approval* and *Enhance at render
     time*), approve each setup, change one role on a shot and confirm it turns `stale` until re-approved, run the
     pre-night check, then start **Approved overnight**. Simulate Hermes failing on one render-time shot and verify
     it renders the approved prompt with a fallback note; retry a failed render and confirm the cached enhanced
     prompt is reused unchanged; inspect the morning "As approved vs As rendered" diff.
