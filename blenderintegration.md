# Blender Integration Plan

**Status:** Implementation plan grounded in the current checkout
**Product:** IV Studio / Techlit Studio
**Audience:** Product, desktop, Blender add-on, QA, and release engineering
**Priority key:** P0 = release blocker, P1 = first follow-up, P2 = later

## 1. Executive summary

Build the Blender integration by hardening and unifying the two paths already present in this checkout rather than introducing a third transport or a second rendering backend:

1. **IV Studio Link:** a small, offline-capable Blender add-on. IV Studio exports a film bundle; Link builds it into a Blender scene; Blender renders shot previews; IV Studio imports the clips and attaches them to the correct shots as guidance videos.
2. **Techlit Studio for Blender:** the full add-on. It starts IV Studio's existing MCP server over stdio and exposes shot creation, takes, image and audio generation, film export, the queue, and the Library inside Blender.

The core product loop is:

**Approved story and beats in IV Studio → low-cost per-beat storyboard images → editable 3D staging and synchronized sound in Blender → shot-accurate previs clips and optional audio timeline → guidance on the same IV Studio shots → AI takes that follow the staging, camera, timing, performance, and dialogue.**

The storyboard path exports one user-reviewed reference image per beat into a dedicated **IVS Storyboard Reference** VSE scene. Images sit at exact beat frame ranges with prompts and stable metadata so a 3D animator can recreate the intended composition and action. They are reference-only and never appear in the animator's final render.

Audio is a first-class part of the integration: spoken lines stay synchronized to their shots, generated speech/music/sound effects can be placed in Blender's Video Sequencer (VSE), and Blender audio placements can return to an IV Studio edit without losing timing or provenance. Secondary motion is also first-class direction: body response, follow-through, contact, material/environment response, micro-performance, and meaningful stillness travel with each beat as animator notes and as video-prompt direction.

IV Studio remains the owner of films, prompts, jobs, generated media, audio assets, and the Library. Blender remains the owner of the 3D scene, cameras, animation, VSE arrangement, and Blender rendering. The add-ons never call ComfyUI directly and never maintain a separate project database.

The first production release should not be judged by the number of exposed MCP tools. It should be judged by whether a two-shot film can make a complete, restart-safe, repeatable round trip on Windows, macOS, and Linux without wrong-shot attachments, partial-video imports, lost edits, or a frozen Blender session.

## 2. What already exists in this checkout

This is the implementation baseline, not a claim that every item is already released or validated with a real Blender installation.

| Area | Current implementation | Planning implication |
| --- | --- | --- |
| App UI | `src/renderer/src/components/Blender.jsx` exports selected scenes, optionally includes takes, builds one timeline or per-scene `.blend` files, imports clips, and attaches guidance. | Keep this page as the offline round-trip control center; improve status, conflicts, and recovery. |
| Desktop service | `src/service/blender.js` discovers Blender, writes bundles, starts Blender, watches `out/`, records runs, and attaches clips by manifest shot ID or filename label. | Extend this service with contracts, validation, idempotency, locks, and durable operation state. |
| Scene builder | `resources/blender/previz_build.py` builds cameras, markers, mannequins, blocking, sketches, prompts, script text, voice lines, and reference takes. | Preserve the useful builder; make rendering and manifests atomic and versioned. |
| Offline add-on | `blender/link/iv_studio_link.py` provides Import and Export without a server connection. | Keep it small and self-contained; make its output protocol identical to the full add-on's. |
| Full add-on | `blender/iv_studio/` contains panels, operators, property groups, film export, shot export, an MCP client, server discovery, and a main-thread bridge. | Reuse it; harden lifecycle, rendering, capability checks, and tool safety. |
| Audio | `blender/iv_studio/operators.py` generates spoken lines and music; `roundtrip.py` imports audio as VSE sound strips; `previz_build.py` and `filmexport.py` place shot voice lines. MCP already exposes `speak_line`, `list_lines`, `make_music`, `make_sound`, `list_music`, `list_sounds`, `add_media`, and `edit_timeline`. | Complete the Audio panel with sounds/ambience and deliberate VSE placement; preserve dialogue timing in both export paths; add a versioned audio return contract. |
| MCP API | `src/mcp/server.js` exposes `export_blender_bundle` and `attach_guidance`, plus the wider studio API. | Preserve these tool names and evolve responses additively. |
| Guidance consumption | `src/service/productions.js` turns `shot.guidance` into reference mode with `<Video 1>` and explicit camera/blocking instructions. | Do not create a second guidance mechanism. Add provenance and revision safety around the existing field. |
| Packaging | `npm run dist:blender` builds the full add-on zip and the single-file Link add-on through `scripts/make-blender-addon.mjs`. | Add compatibility metadata, checksums, install verification, and release assets. |
| Automated coverage | `test/blender.mjs` and `test/guidance.mjs` cover discovery, bundles, fake-Blender rendering, watcher attachment, and guidance request construction. | Keep these fast tests, then add Python and real-Blender integration layers. |

Baseline checks run while preparing this plan:

- `node test/blender.mjs`: **9 passed**.
- `node test/guidance.mjs`: **3 passed**.
- These tests use a fake Blender process. They do not prove add-on registration, actual rendering, video validity, packaged-app discovery, or cross-platform behavior.

## 3. Product goals and boundaries

### 3.1 Goals

- **Shot- and beat-accurate:** every returned clip is associated with stable film, scene, and shot IDs, and every storyboard strip is associated with a stable beat ID and exact frame range, never only a display name.
- **Reference-safe:** low-cost storyboard images remain reviewable planning assets and cannot leak into the 3D render or become AI guidance unintentionally.
- **Natural by direction:** secondary motion has a visible cause, follows the primary action, settles, and preserves continuity; Blender is not expected to fake realism with random mannequin motion.
- **Non-destructive:** importing a bundle does not overwrite the user's open scene; importing a clip does not silently replace unrelated work or a conflicting guidance choice.
- **Restart-safe:** either application may close and reopen without duplicating imports, attaching incomplete files, or losing operation history.
- **Responsive:** long Blender renders and all MCP I/O leave the Blender UI usable.
- **Local-first:** the offline path needs no account, socket, cloud service, or running IV Studio window.
- **Shared state:** the connected add-on uses the same projects, queue, characters, voices, music, sounds, and Library as the desktop app.
- **Synchronized audio:** dialogue, music, effects, and ambience retain their shot/timeline positions, source IDs, trims, volume, fades, and mute state across the supported round trips.
- **Understandable:** the UI shows what is linked, what changed, what is rendering, what failed, and what will happen before media, audio placements, or guidance is replaced.
- **Portable:** bundles use relative media paths and can be moved between machines and supported Blender versions.
- **Releasable:** versioned contracts, reproducible artifacts, real-Blender tests, and platform acceptance gates are part of the feature, not follow-up chores.

### 3.2 Non-goals for the first production release

- A new TCP/WebSocket server or a remote Blender control protocol.
- Direct ComfyUI calls from Python.
- Real-time viewport streaming or continuous two-way scene synchronization.
- A general-purpose `.blend` project format inside IV Studio.
- Automated rigging, retopology, character generation, or asset licensing management.
- Moving Blender/Cycles final-frame rendering into IV Studio's AI render queue.
- Replacing Blender or IV Studio with a full digital audio workstation; multi-track editing supports the film round trip, not unlimited mixer, plugin, or mastering features.
- Replacing rendered guidance video with camera-only or geometry-only AI input.
- Supporting every Blender release. Only explicitly tested versions are advertised.

## 4. Primary workflows

### 4.1 Offline film → previs → guidance (Link, primary path)

1. The user selects a film in IV Studio, chooses scenes, layout, and whether to include existing takes.
2. IV Studio creates an immutable, versioned bundle with a unique bundle ID and a shot map.
3. The user opens the bundle through Link. Link creates a new scene and runs the bundled scene builder.
4. The user edits sets, cameras, blocking, and timing in Blender.
5. **Export to IV Studio** renders selected or missing shots into temporary paths, validates each output, writes a completed render manifest, and writes the attach request last.
6. IV Studio notices the completed batch, validates the bundle and media, imports each clip once, and records per-shot import results.
7. Because the user explicitly requested export to IV Studio, compatible clips become guidance automatically. Conflicts are left pending for a user decision; the previous guidance remains active.
8. **Film it** uses the existing `<Video 1>` guidance request path. The user can also add the previs to an edit or open it as a Create reference.

### 4.2 Connected Blender → AI shot (full add-on)

1. The add-on discovers or is explicitly pointed at IV Studio and starts the MCP server over stdio.
2. It negotiates MCP, reads server/tool information, and checks Blender integration capabilities before enabling actions.
3. The user writes a prompt or uses a shot camera's prompt, renders a still or previs snapshot, and hunts takes.
4. IV Studio owns the generation job. Blender polls or receives job updates and displays outputs without worker threads touching `bpy`.
5. A selected result is imported as an image, textured plane, or VSE strip.
6. Paid actions show price and require confirmation in Blender before the confirmed tool call is sent.

### 4.3 Film export for shot-by-shot Blender work

1. The full add-on reads a film through MCP and writes one `.blend` per scene, or the app exports a split bundle.
2. Every shot camera carries the same stable metadata in both paths.
3. The user sends one shot or all shots back as hunts, or renders guidance clips into a linked bundle.
4. A re-export creates a new bundle or bundle revision. It never silently rewrites a scene the user is editing.

### 4.4 Dialogue, music, effects, and ambience

1. **Film → Blender:** IV Studio includes each shot's voice line in the portable bundle. The builder creates a VSE sound strip at the shot's exact start frame and tags it with film, scene, shot, and source-audio IDs. Included music, effects, and ambience use their saved timeline placements when available.
2. **Generate in Blender:** the full add-on's Audio panel calls the existing IV Studio services for dialogue (`speak_line`), music (`make_music`), and effects/ambience/loops (`make_sound`). It displays existing lines, songs, and sounds as well as new jobs.
3. **Place deliberately:** the user chooses **Shot start**, **Playhead**, or **Replace selected strip**, plus a destination track. Dialogue defaults to its linked shot start; music defaults to A1 or the film's music track; effects and ambience use separate tracks. No generation job modifies the VSE until the user chooses a result and placement.
4. **Use in AI shots:** a spoken result can be attached to the current shot as its voice line and included in the next `generate_previews` call. Replacing an existing voice line requires confirmation and preserves the previous source.
5. **Blender → IV Studio:** an explicit **Export audio to IV Studio** action writes portable copied audio, a mix when requested, and an audio manifest describing VSE placements. The user selects a target IV Studio edit and preview mode before anything is inserted or replaced.
6. **Back in the edit:** IV Studio validates the batch and imports a new audio revision through the existing `add_media` and `edit_timeline` services. Dialogue can instead be attached shot by shot. Original Blender strips and previous IV Studio edit revisions remain recoverable.

Offline Link preserves and renders bundled dialogue but does not need audio generation or full mix round-trip controls; those belong to the connected add-on and the app.

### 4.5 Approved storyboard → Blender VSE reference for a 3D animator

1. The director finalizes a story revision and chooses a compatible low-cost image model from the existing IV Studio image-model service. The setup shows readiness, draft settings, reference support, time/cost, and scope before generation.
2. IV Studio generates one draft image per beat from the approved shot/beat contract, with stable scene/shot/beat IDs and source fingerprints. The user reviews, retries, compares, and approves images individually. Unchanged approved images are cached and never needlessly regenerated.
3. The director chooses **Export to Blender** without generating AI video. The bundle includes approved images, `storyboard.json`, exact fps/frame maps, prompts, character/location references, dialogue, and secondary-motion/continuity notes. Missing or stale images produce visible warnings/placeholders, never unrelated substitutions.
4. The Blender builder creates a dedicated **IVS Storyboard Reference** VSE scene. Each beat image becomes a strip spanning that beat exactly, with shot/beat markers and metadata. An optional `REF_STORYBOARD` channel in the working VSE is muted and excluded from rendering by default.
5. The animator scrubs the reference scene while building the 3D set, cameras, blocking, performance, and timing in the working scene. Reference images and their labels never enter the 3D render or the AI guidance clip.
6. The animator exports the actual 3D previs to IV Studio. H3 uses it for camera/blocking guidance while excluding greybox appearance; the shot contract supplies performance, lighting, sound, and secondary-motion direction separately.
7. Story or timing changes mark only affected images/strips stale. Re-export creates a new bundle revision with an image/timing change summary; it never modifies the animator's working `.blend` silently.

The image-generation model for storyboard frames is independent of the video-generation model. A low-cost image choice does not restrict the later H3/Seedance/LTX choice, subject to each video model's reference capabilities.

## 5. Target architecture

```text
┌──────────────────────────── IV Studio desktop ────────────────────────────┐
│ Blender page                                                              │
│      │ Electron IPC                                                       │
│      ▼                                                                    │
│ Blender service ─── film/guidance services ─── Library / Create / Film it │
│      │                 ▲                                                  │
│      │ bundle + watch  │ validated import events                          │
└──────┼─────────────────┼──────────────────────────────────────────────────┘
       │                 │
       ▼                 │
 Versioned bundle folder: film.json, bundle.json, storyboard.json, media/, out/
       │                 │
       │ Import          │ completed render batch + attach request
       ▼                 │
┌────────────────────────┴──────────────────────────────────────────────────┐
│ Blender                                                                   │
│ IV Studio Link ─────────────── offline file round trip                    │
│ Techlit Studio add-on ── stdio/MCP ── IV Studio MCP server                │
│      │                                      │                             │
│      └──── background Blender render worker │ same service layer          │
│                                             └──── films, jobs, Library    │
└───────────────────────────────────────────────────────────────────────────┘
```

### 5.1 Architecture decisions

- **Use files for offline interchange and MCP stdio for connected control.** Do not bridge these with an additional network service.
- **Use one shared contract for both add-ons.** The app, Link, full add-on, headless builder, and MCP tools must read and write the same bundle and render manifests.
- **Keep `bpy` on Blender's main thread.** Worker threads may perform MCP I/O, downloads, hashing, and file probes only. Long renders run in a separate Blender process against a saved snapshot.
- **Keep generation in IV Studio.** Blender supplies references and receives results; it does not duplicate model, queue, pricing, or credential logic.
- **Make bundles immutable snapshots.** Changes in IV Studio produce a new export; changes in Blender produce a new render batch.
- **Make import idempotent.** Repeating a watcher event, attach request, or MCP call must return the existing result rather than create another run or replace guidance twice.
- **Prefer explicit conflict states over last-writer-wins.** A stale shot or changed guidance pointer requires reconciliation.
- **Share code before adding features.** The Link and full add-on must not drift into separate filename, frame-range, or metadata conventions.

## 6. Versioned interchange contract

### 6.1 Bundle layout

```text
<bundle>/
  bundle.json          # export identity, compatibility, film and shot map
  film.json            # portable film snapshot; relative media paths
  storyboard.json      # approved per-beat images, timing, prompts, provenance
  shotlist.md          # human-readable reference
  previz_build.py      # version-matched scene builder for offline use
  media/               # sketches, faces, places, dialogue, music, sounds, optional takes
    storyboard/        # approved low-cost beat-reference images
  scenes/              # optional per-scene .blend files
  out/
    previz.json        # completed video render manifest
    audio.json         # optional completed VSE audio placement manifest
    audio/             # portable source audio and optional stems
    mix.wav            # optional rendered full mix
    attach.json        # written last; requests one video/audio batch import
    shot_1_1.mp4       # completed, validated clips only
    shot_1_2.mp4
    import-result.json # app-written per-batch result; never an input flag
```

Temporary renders and JSON writes use non-final names such as `.ivs-tmp-<batch>-<shot>` and are renamed only after successful completion. Watchers ignore all temporary names.

### 6.2 `bundle.json` v2

The current fields remain for compatibility. v2 adds explicit identity and revision information:

```json
{
  "schemaVersion": 2,
  "app": "iv-studio",
  "appVersion": "<app version>",
  "kind": "film",
  "bundleId": "<uuid>",
  "filmId": "<film id>",
  "name": "Bus Stop",
  "createdAt": "<ISO timestamp>",
  "split": false,
  "takes": false,
  "shotMap": [
    {
      "id": "<shot id>",
      "sceneId": "<scene id>",
      "label": "1.1",
      "seconds": 5,
      "sourceFingerprint": "<hash of shot fields that affect staging>"
    }
  ]
}
```

Rules:

- `bundleId` is unique per export and is copied into scene custom properties and every output manifest.
- `shotMap.id` is authoritative. `label` is a human-readable compatibility fallback only.
- `sourceFingerprint` covers shot identity and staging-relevant fields: prompt/action, stage, camera, duration, aspect, cast references, and voice timing. Unrelated film edits do not create false conflicts.
- Filenames and relative media paths are portable and normalized. The builder resolves `media/` only inside the bundle.
- Unknown additive fields are ignored. An unsupported major schema version stops with a clear upgrade message.

### 6.3 `out/previz.json` v2

```json
{
  "schemaVersion": 2,
  "bundleId": "<uuid>",
  "batchId": "<uuid>",
  "filmId": "<film id>",
  "fps": 24,
  "shots": [
    {
      "id": "<shot id>",
      "sceneId": "<scene id>",
      "label": "1.1",
      "file": "shot_1_1.mp4",
      "status": "complete",
      "frames": 120,
      "seconds": 5,
      "width": 960,
      "height": 540,
      "sha256": "<content hash>",
      "camera": { "lens": "normal", "move": "push", "height": "eye" },
      "people": ["Tess"],
      "action": "Tess waits.",
      "prompt": "The shot prompt"
    }
  ]
}
```

Only `status: complete` entries with an existing, readable, non-empty video are eligible. IV Studio additionally probes codec, dimensions, frame rate, and duration with its existing ffprobe tooling. A mismatch is reported, not silently repaired.

### 6.4 `out/attach.json` v2

```json
{
  "schemaVersion": 2,
  "bundleId": "<uuid>",
  "batchId": "<uuid>",
  "filmId": "<film id>",
  "createdAt": "<ISO timestamp>",
  "files": ["shot_1_1.mp4", "shot_1_2.mp4"],
  "audioManifest": "audio.json"
}
```

The attach request is the final file in the transaction. It names exactly one completed batch. `audioManifest` is optional and is included only after every referenced audio file and the manifest itself are complete. The app atomically records the result before clearing or archiving the request so a crash cannot cause duplicate attachment.

### 6.5 `out/audio.json` v1

Audio uses its own additive manifest so existing v2 video bundles remain valid. Times are stored as integer frames plus the scene's rational frame rate, not rounded seconds.

```json
{
  "schemaVersion": 1,
  "bundleId": "<uuid>",
  "batchId": "<same completed batch id>",
  "filmId": "<film id>",
  "fps": 24,
  "fpsBase": 1,
  "frameStart": 1,
  "frameEnd": 241,
  "mix": { "file": "mix.wav", "sha256": "<content hash>" },
  "clips": [
    {
      "id": "<stable VSE strip/audio revision id>",
      "kind": "dialogue",
      "file": "audio/dialogue_1_1.wav",
      "sourceId": "<IV Studio line/song/sound id, when applicable>",
      "shotId": "<linked shot id or null>",
      "sceneId": "<linked scene id or null>",
      "track": 2,
      "startFrame": 1,
      "endFrame": 121,
      "sourceStartFrame": 0,
      "volume": 1.0,
      "muted": false,
      "fadeInFrames": 0,
      "fadeOutFrames": 0,
      "sha256": "<content hash>"
    }
  ]
}
```

Rules:

- `kind` is `dialogue`, `music`, `sfx`, `ambience`, or `loop`; the default track layout is dialogue on A1, music on A2, effects on A3, and ambience/loops on A4, while preserving actual Blender track numbers in the manifest.
- `startFrame`/`endFrame` describe timeline placement; `sourceStartFrame` describes the trim into the source. The importer converts to seconds only at the IV Studio edit boundary using the same fps/fps-base.
- Every source file is copied into `out/audio/` or another explicitly registered portable audio directory. Automatic imports never depend on an arbitrary absolute path left in a `.blend` file.
- `mix` is optional. Individual clips are required for editable timeline round trips; a mix alone can be imported as one flattened audio asset but cannot reconstruct placements.
- Pan, pitch/speed changes, effects, and Blender-only audio modifiers that the IV Studio edit cannot represent are rendered into a stem or flattened mix and reported as such. They are not silently discarded.
- Missing, ambiguous, unsupported, or out-of-range placements are returned as per-clip warnings/errors. Valid clips do not get silently retimed to make an invalid manifest fit.
- Import always targets an explicitly selected edit and creates a new reviewed revision. It never clears or replaces existing tracks as a side effect of folder watching.

### 6.6 `storyboard.json` v1

This additive manifest links approved low-cost storyboard images to the same film/scene/shot/beat hierarchy. Frames are zero-based and end-exclusive; image paths are relative to the bundle.

```json
{
  "schemaVersion": 1,
  "bundleId": "<uuid>",
  "storyboardRevision": "<approved storyboard revision>",
  "sourceStoryRevision": "<approved story revision>",
  "fps": 24,
  "fpsBase": 1,
  "aspect": "16:9",
  "modelBatches": [
    { "model": "<user-selected low-cost image model>", "preset": "reference-draft" }
  ],
  "shots": [
    {
      "sceneId": "SC03",
      "shotId": "SC03_SH07",
      "startFrame": 0,
      "endFrame": 144,
      "beats": [
        {
          "beatId": "beat_01",
          "fromFrame": 0,
          "toFrame": 36,
          "image": "media/storyboard/SC03/SC03_SH07/beat_01.png",
          "sha256": "<content hash>",
          "imageRevision": 3,
          "sourceFingerprint": "<beat field hash>",
          "action": "Mara notices the letter.",
          "camera": "Medium close-up, eye level.",
          "secondaryMotion": {
            "intensity": 1,
            "contact": "Bag handles swing once after landing.",
            "followThrough": "Her coat settles after she stops.",
            "endState": "Stillness while she holds eye contact."
          },
          "prompt": "<compiled storyboard-image prompt>"
        }
      ]
    }
  ]
}
```

Rules:

- One image per beat is the default. Every current beat image travels — approved or draft — with its `status` saying which; the VSE reference labels drafts. Missing/stale images carry an explicit status and export warning; never substitute another beat's image.
- `beatId`, `sourceFingerprint`, and `imageRevision` drive cache invalidation and VSE reconciliation. Reordering does not change them.
- `modelBatches` records actual provenance. Changing models affects only newly generated images.
- Prompts, action, camera, performance, continuity, and secondary-motion notes are metadata, not burned into the pixels.
- Generated images contain no labels, borders, arrows, timestamps, or watermarks. Strip names and markers provide those externally.
- All media resolves inside `media/storyboard/`; absolute paths, traversal, and symlink escapes are rejected.
- Export includes approved images by default and never requires AI video generation.

### 6.7 Exact storyboard VSE timing

Convert zero-based, end-exclusive beat frames to Blender's one-based VSE range:

```text
blenderStripStart = fromFrame + 1
blenderStripEndExclusive = toFrame + 1
```

For a six-second shot at 24 fps:

| Beat | Story frames, end-exclusive | Blender coverage |
| --- | --- | --- |
| beat_01 | 0–36 | Start at frame 1; covers 1–36 |
| beat_02 | 36–96 | Start at frame 37; covers 37–96 |
| beat_03 | 96–144 | Start at frame 97; covers 97–144 |

The builder creates one image strip per beat in **IVS Storyboard Reference**, with shot/beat markers and custom properties for all IDs, revisions, prompt, action, camera, secondary motion, and content hash. The reference scene has the same fps/fps-base and timing as the working scene. An optional working-VSE `REF_STORYBOARD` channel is muted and render-excluded by default.

### 6.8 Backward compatibility

- Read current unversioned bundles as **v1**.
- v1 filename matching is allowed only when the label maps to exactly one shot in the bundle.
- Duplicate labels, missing shot IDs, film-ID mismatches, path escapes, and ambiguous matches fail per clip with a visible reason.
- New app versions can import older bundles. New add-ons must refuse a newer unsupported schema rather than guess.
- `export_blender_bundle` and `attach_guidance` keep their names. New response fields are additive; v2 requests may include `bundleId` and `batchId` for idempotency.

## 7. Identity, revisions, and conflict behavior

### 7.1 Stable metadata in Blender

Every generated scene and shot camera carries, as applicable:

- `ivs_schema_version`
- `ivs_bundle_id`
- `ivs_film_id`
- `ivs_scene_id`
- `ivs_shot_id`
- `ivs_beat_id` on storyboard strips and beat markers
- `ivs_storyboard_revision` / `ivs_story_revision`
- `ivs_image_revision` / `ivs_image_sha256` on storyboard strips
- `ivs_label`
- `ivs_frame_start` / `ivs_frame_end`
- `ivs_source_fingerprint`
- `ivs_prompt_text`

The offline builder and `filmexport.py` must use the same names and meanings. Display labels such as `SH001` and `1.1` may differ in presentation, but IDs may not.

### 7.2 Import identity

A completed video clip's idempotency key is:

```text
(bundleId, batchId, shotId, sha256)
```

An audio asset's key is `(bundleId, batchId, audioClipId, sha256)`; an optional flattened mix has `(bundleId, batchId, "mix", sha256)`. Timeline reimports target a new explicit edit revision and never duplicate media merely because the same source is placed more than once.

A v1 video fallback uses canonical bundle path, shot ID, canonical file path, size, modification time, and content hash. Runs retain bundle, batch, shot, source `.blend` provenance when available, and content hash. Audio retains source line/song/sound ID, shot/scene links, VSE strip ID, and timing metadata. Reprocessing the same batch returns the existing per-shot and per-audio-clip result.

### 7.3 Guidance updates

- Store guidance as a small revision record with file, source run, bundle, batch, attached time, and source fingerprint. Keep the existing `shot.guidance` pointer for rendering compatibility during migration.
- If the current shot fingerprint matches and the user requested this export, advance the guidance pointer and retain the previous revision.
- If the shot changed after export, or another guidance revision was attached in the meantime, mark the result **Needs review**. Do not attach automatically.
- The review UI shows current versus incoming clip, shot changes, and **Use this render** / **Keep current**.
- All valid clips remain available as Blender runs even when guidance attachment is blocked.
- Restoring a previous guidance revision is a P1 UI feature; preserving the data needed for it is P0.

### 7.4 Voice-line and edit revisions

- A shot's voice line has the same provenance model as guidance: source audio ID/file, bundle or MCP origin, attached time, and previous revision.
- Generating or importing a new line does not replace the shot's current voice line until the user chooses **Use as shot voice**. The previous line remains in Audio → Lines and in revision history.
- Returning a Blender audio arrangement requires a target edit and an expected edit revision. If the edit changed after the audio export began, IV Studio shows a review rather than overwriting newer timeline work.
- Media-bin insertion is idempotent by content and source identity. Timeline placement is idempotent by audio batch and target revision.
- Muting, volume, fades, trims, and track positions are data in the audio manifest. Unsupported transformations use an explicitly labeled rendered stem/mix fallback.

## 8. Component implementation plan

### 8.1 Desktop Blender service — `src/service/blender.js`

**P0**

- Add schema readers/writers, validation, bundle registration, and v1 migration.
- Read the approved storyboard revision, copy per-beat images, and write `storyboard.json` with exact frame maps, prompts, model provenance, secondary-motion notes, and content hashes.
- Reuse the existing image-model service for storyboard generation; show a low-cost model selector, readiness, settings, scope, and cost rather than adding a separate image backend.
- Cache storyboard images by beat ID, source fingerprint, compiled prompt, model/settings, aspect, and reference hashes. Only explicit retries or stale beats regenerate.
- Replace ad hoc output discovery with completed-batch processing while retaining manual **Check for new renders**.
- Hash and probe videos before import; never attach a growing or partially written file.
- Make sync and attach idempotent and return structured per-shot statuses: imported, already imported, attached, review required, unmatched, invalid, or failed.
- Verify that the requested film matches the bundle and that every output path resolves inside the bundle's `out/`.
- Surface watcher errors through durable bundle status and renderer events; do not swallow scan failures.
- Add per-bundle operation state: exporting, building, rendering, waiting for import, needs review, complete, failed, or cancelled.
- Add a cross-process bundle lock and stale-lock recovery. The Electron app and an MCP process must not build or import the same batch concurrently.
- Add cancellation and timeout handling for headless Blender, including process-tree cleanup without shell commands.
- Close Blender folder watchers on app shutdown and restart them cleanly when data locations change.
- Preserve logs and operation summaries after restart.

**P1**

- Detect changed source shots and offer re-export of only affected scenes or shots.
- Support selecting a render batch and restoring a previous guidance revision.
- Add disk-space estimates and checks before including takes or rendering all shots.
- Validate `audio.json`, copy/register returned audio in the Library, and create reviewed IV Studio edit revisions through `add_media`/`edit_timeline`; support flattened mixes when stem reconstruction is unavailable.

### 8.2 Scene builder and render worker — `resources/blender/previz_build.py`

**P0**

- Read and write schema v2 and propagate bundle, scene, shot, and fingerprint metadata everywhere.
- Read `storyboard.json` and build a dedicated **IVS Storyboard Reference** VSE scene with one correctly timed image strip per beat, shot/beat markers, stable metadata, and the same fps/fps-base as the working scene.
- Keep reference images out of the working scene's render. An optional working-VSE `REF_STORYBOARD` channel is muted and render-excluded by default; test both configurations.
- Separate scene construction, snapshot rendering, and manifest finalization into testable functions.
- Render to temporary outputs, verify existence and non-zero size, then atomically publish clips and manifests.
- Write attach requests only through the add-on/export path, not as a side effect of a generic headless preview render.
- Preserve and restore camera, frame range, render path, engine, image settings, selection, and other touched settings after every operation, including failures.
- Continue supporting one timeline and split scene files; test both at 24 fps and non-default source durations.
- Place every bundled voice line at its exact shot start and tag its VSE strip with source line and shot IDs. Missing or invalid audio is reported in the build summary rather than silently skipped.
- Preserve voice, music, and sound strips when rebuilding only the 3D scene; never duplicate sound strips on repeated imports.
- Render previs audio with the video when present, using a supported AAC mix, and retain the original source audio separately. A guidance video's sound must not accidentally become a second dialogue track in the IV Studio edit.
- Make the Workbench-to-Cycles fallback visible in the render result and logs.
- Ensure rerendering a shot creates a new batch instead of mixing old and new files under one attach request.

**P1**

- Allow shot selection and per-shot frame-range overrides without changing shot identity.
- Record actual camera transforms and animation metadata alongside the existing descriptive camera fields for reproducibility.
- Export VSE audio placements, copied sources, and optional mix/stems through `audio.json`, preserving trims, track positions, volume, fades, mute state, and fps-base.

### 8.3 Offline Link — `blender/link/iv_studio_link.py`

**P0**

- Keep exactly two primary actions: **Import from IV Studio** and **Export to IV Studio**.
- Add a manual bundle-folder picker. Default discovery is convenient but cannot be required, because portable and custom IV Studio data folders do not necessarily live under the standard config directory.
- Validate bundle compatibility before creating a scene; never create an empty scene and then leave the user with only a script error.
- Use the same v2 metadata, atomic render transaction, validation, and idempotency rules as the full add-on.
- Add selected-shot, missing-shot, and explicit rerender choices without making the basic path harder to understand.
- Move batch animation rendering to a background Blender process using a snapshot of the saved scene. If the file has unsaved changes, offer **Save a snapshot and render**; never overwrite the user's `.blend` path or current file.
- Show worker progress, completion, failure, and cancellation in the sidebar. Do not run `bpy` in worker threads.
- Restore all scene state on cancellation and failure.

### 8.4 Full add-on bridge and MCP client — `blender/iv_studio/`

**P0**

- Preserve the main-thread callback model in `bridge.py`; add bounded queues, stale-callback protection, and clean timer/thread shutdown.
- Reconnect with bounded backoff, clear server-stopped errors, and prevent duplicate servers or timers after repeated Connect clicks.
- Negotiate standard MCP protocol behavior through the SDK/client handshake, then call a read-only `get_blender_capabilities` tool for app version, supported bundle schemas, and feature flags.
- Version `CLIENT_INFO` from the packaged add-on rather than a separate hard-coded release number.
- Recover known active job IDs after reconnect and deduplicate job outputs.
- Move previs and batch renders out of Blender's UI process as described for Link.
- Require snapshot completion before sending generated references; failed prepare/upload calls must stop the hunt rather than silently sending an unsuitable local file.
- Apply timeouts, maximum download size, and partial-file cleanup to cloud media downloads. Never write credentials or signed URLs into `.blend` text blocks or logs.
- Complete the Audio panel: spoken lines, music, sound effects, ambience, and loops; existing line/song/sound browsers; job progress; preview; and explicit VSE placement at shot start, playhead, or selected-strip replacement.
- Add `make_sound`/`get_sound` alongside the existing speech and music calls, and use `list_lines`, `list_music`, and `list_sounds` rather than maintaining Blender-only audio catalogs.
- Keep generated audio unplaced until the user chooses a completed take. Tag imported strips with source ID and linked shot ID, and preserve the previous strip when replacement is declined or fails.
- Let a spoken result become the current shot's voice-line reference only after confirmation; pass that same file through the existing shot request path for lip-sync.
- Make generic **All tools** an advanced, default-off panel. Categorize tools as read-only, mutating, paid, installing/settings-changing, or destructive. Destructive and privileged actions require a specific local confirmation; paid actions also require price confirmation.
- Return structured errors to the panel that initiated the action instead of replacing the global connection status for unrelated failures.

**P1**

- Add job notifications where the server supports them, retaining polling as a compatibility fallback.
- Cache small Library thumbnails and metadata with explicit memory limits.
- Add per-scene saved shot/export configurations and a compact recent-activity view.

### 8.5 Server discovery — `blender/iv_studio/launch.py`

**P0**

- Prefer an explicit app-generated launch manifest containing the same command, arguments, environment requirements, data directory, app version, and integration version that IV Studio already uses for MCP clients.
- Treat the manifest as launch configuration, not as a place for API keys or other secrets.
- Retain explicit custom command/repository preferences for development, then installed-app discovery, then limited development-checkout discovery as fallbacks.
- Support portable and relocated data folders through the manifest and explicit preferences.
- Avoid broad home-directory scans on every connection attempt. Cache successful discovery and revalidate it.
- Check executable and server presence before starting; report the exact attempted source and an actionable fix.
- Verify packaged Windows, macOS, AppImage, and development launches in their real install layouts.

### 8.6 MCP API — `src/mcp/server.js`

**P0**

- Keep `export_blender_bundle` and `attach_guidance` as the stable public API.
- Add the read-only `get_blender_capabilities` tool and annotate it read-only.
- Extend export options only where needed: scene selection, split layout, takes, and schema version negotiation.
- Extend attach with `bundleId`/`batchId`, return idempotent structured results, and reject wrong-film or unregistered bundle paths.
- Add a read-only bundle/import status tool if the full add-on needs to display asynchronous app-side results; do not poll arbitrary folders from Python.
- Reuse the existing audio generation/list tools and edit operations. Add a narrowly scoped `import_blender_audio` tool only for validated audio-manifest import into an explicitly selected edit; do not make Python assemble raw `edit_timeline` operations without server-side validation.
- Route Blender mutations through the same activity log as other MCP changes, with client identity and no full prompt/media dumps in logs.

### 8.7 Film and guidance state — `src/service/productions.js`

**P0**

- Introduce per-shot source fingerprints and guidance/voice-line revision metadata with backward-compatible loading.
- Make read-modify-write operations that attach guidance or replace a shot voice line safe across the Electron and standalone MCP processes. Atomic rename prevents torn JSON but does not by itself prevent lost updates.
- Use a per-film cross-process lock or a small transaction helper that rereads, verifies the expected revision, writes atomically, and retries safe operations. A failed revision check produces a conflict, not an overwrite.
- Preserve current guidance during import conflicts and expose enough state for the review UI.
- Continue using the existing `shotRequest` guidance behavior without changing its prompt semantics unless separately tested.

### 8.8 App IPC and Blender page

**P0 — `src/main/index.js`, `src/preload/index.js`, `src/renderer/src/components/Blender.jsx`**

- Validate IPC arguments and registered bundle paths in the main process; the preload API is not a security boundary.
- Add cancel, operation status, import results, conflicts, log reveal, and add-on artifact actions to the IPC surface.
- Replace the single transient `building` indicator with durable per-bundle and per-shot status.
- Show attached, already imported, needs review, unmatched, invalid, and failed counts separately.
- Add a conflict review dialog that never discards the current guidance implicitly.
- Provide **Show add-on files**, install instructions, detected Blender version, supported-version status, and a connection/launch diagnostic action.
- Keep **Export to Blender** usable when Blender is not installed.
- Ensure notifications are not the only record of watcher failures.

**P1**

- Add per-shot thumbnails, source/current fingerprints, re-export changed shots, and guidance history.
- Add deep links from a film shot to its Blender bundle and from an imported run back to the exact shot.

### 8.9 Duplicate export logic

`blender/iv_studio/filmexport.py` and `resources/blender/previz_build.py` currently solve overlapping scene-export problems with different labels and metadata. Do not let those formats drift.

- Define one metadata and frame-range contract first.
- Extract shared pure-Python helpers where packaging permits.
- Keep Link self-contained by generating or embedding the small required shared portion at build time, with a source-of-truth check in tests.
- Add a fixture asserting that app-built, Link-built, and full-add-on-built scenes produce equivalent shot maps, dialogue placement, storyboard VSE strips, beat metadata, and attach manifests.

### 8.10 Audio and editorial integration

**Relevant code:** `blender/iv_studio/{operators,panels,props,roundtrip,filmexport}.py`, `resources/blender/previz_build.py`, `src/mcp/server.js`, `src/service/{voices,music,sounds,edits,blender}.js`.

**P0**

- Establish one fps/fps-base conversion helper and one track/placement metadata convention for every audio path.
- Probe audio before placement: readable container/codec, duration, channels, and sample rate. Accept the formats already supported by IV Studio and Blender; transcode through IV Studio's existing media tooling only with an explicit, logged conversion.
- Ensure `roundtrip.render_previs` does not unconditionally disable audio when the scene has VSE sound. Configure a supported audio codec and restore all audio/render settings afterward.
- Keep voice-line media in portable bundles and ensure both scene builders produce the same strip start, duration, and shot metadata.
- Add a default track map and collision behavior: never overwrite an occupied strip implicitly; choose the requested free track or ask.
- Import a generated result as a sound strip with source ID, content hash, shot/scene link, and original file provenance. Downloaded/cloud audio lands in a managed local cache before VSE insertion.
- Display duration and clipping when a line is longer than its shot. Do not stretch speech silently; the user chooses overflow, trim, or a different shot duration.

**P1**

- Implement `audio.json` export, portable source copying, optional full mix, and stems for transformations the IV Studio edit cannot represent.
- Add **Export audio to IV Studio** with target edit, expected edit revision, and a preview of adds, replacements, unsupported transformations, and conflicts.
- Import through the existing edit service as one transaction: all operations validate first, media is deduplicated, and failure leaves the previous edit unchanged.
- Preserve source timing and channel layout where the edit supports it. Loudness normalization, mastering, and automatic ducking remain outside this integration unless separately specified.

### 8.11 Secondary motion and animator direction

**Relevant data:** shot/beat performance contract, `storyboard.json`, storyboard-image prompts, shot-camera custom properties, and the eventual H3 prompt compiler.

Secondary motion is transported as **direction**, not as a demand that greybox mannequins simulate realism. Each beat may include:

- body anticipation, balance, weight shift, and settling;
- hair/cloth/accessory follow-through;
- hand grip, pressure, release, and object response;
- breath, delayed blink, eye shift, jaw release, and listening delay;
- material-specific behavior and environmental response;
- the exact meaningful stillness/end state.

Rules:

- Preserve the sequence **intention → anticipation → primary action → delayed response → settling → stillness**.
- Limit each beat to one or two motivated responses. Never inject random motion merely to make previs look busy.
- Reference images show the readable pose/composition; timed responses remain in beat metadata and are visible in an **Animator notes** text block and shot/beat inspector.
- Optional basic previs keyframes may approximate body settle, prop swing, object inertia, and environmental reactions. Complex cloth, hair, facial, and fluid behavior remains the animator's craft and is not faked by the builder.
- Every response preserves character identity, prop state, eyelines, camera axis, and incoming/outgoing continuity.
- When Blender previs becomes `<Video 1>`, describe it as camera/blocking guidance only. The H3 prompt separately supplies material, performance, lighting, sound, and secondary-motion intent so greybox limitations do not become creative instructions.
- Add secondary-motion review to the 3D handoff: missing response, simultaneous/robotic response, over-motion, wrong material, broken contact, continuity drift, and sound mismatch.

## 9. User experience specification

### 9.1 App page hierarchy

Keep the current four-step mental model, but make state explicit:

1. **Choose film and scenes** — source revision, media size, layout.
2. **Export** — bundle path, schema/compatibility, add-on installation help.
3. **Build and render** — active process, shot progress, cancel, logs, GUI versus headless state.
4. **Import and use** — per-shot result, guidance status, conflict review, Add to edit, Use as reference.

A bundle summary should answer:

- Which film and export is this?
- Which Blender scene or file is linked?
- Which shots have renders?
- Which renders are new, already imported, attached, or waiting for review?
- Is any process still running?
- What should the user do next?

### 9.2 Storyboard review and Blender reference UX

Before export, the IV Studio storyboard workspace provides model selection, generation scope, per-beat progress, contact sheet, timeline, image inspector, compare/retry, and approval. The model selector shows compatible ready models, local/cloud execution, low-cost draft settings, reference support, and cost. The user can choose the entire film, a scene/shot, missing images, stale images, or selected beats.

The Blender export review lists approved, missing, stale, and changed images and exact timing changes. **Generate video** and **Export to Blender** are separate actions; neither forces the other.

In Blender, the Scene selector exposes **IVS Storyboard Reference** beside the working scene. The VSE shows labeled beat images and markers; a beat inspector/text block shows action, prompt, camera, performance, continuity, and secondary-motion notes. A visible label says **Reference only — not final frames**. The animator can pin/compare reference and working scenes, then render only the working 3D scene.

### 9.3 Blender sidebar hierarchy

For Link, avoid feature growth beyond the core loop and advanced collapsible options.

For the full add-on:

1. Connection and compatibility status.
2. Film ⇄ Blender and current linked shot.
3. Create · Shot and Takes.
4. Queue and Library.
5. Image and Audio.
6. Advanced tools, hidden by default.

The Audio panel has four sections: **Dialogue**, **Music**, **Sounds**, and **On the timeline**. Each generation section exposes only its relevant inputs, readiness/missing-model state, progress, and completed takes. **On the timeline** shows the selected strip's source, linked shot, track, start/end, trim, volume, fades, and mute state. Every result offers Preview and a placement action; generation alone never changes the VSE. The audio export action shows the target edit and a review summary before running.

Use the same public product name in the app, both add-ons, install files, and errors. Resolve the current IV Studio/Techlit Studio labeling at release time rather than making users infer that two names are separate products.

### 9.4 Error language

Every error contains:

- what could not happen;
- the affected film/shot or operation;
- whether existing media and guidance are safe;
- the next action;
- an optional technical-details/log disclosure.

Example: “Shot 1.2 changed after this bundle was exported. Its new clip is in Blender previz, but guidance was not replaced. Review the clips to choose which one Film it should use.”

## 10. Reliability, safety, privacy, and security

### 10.1 File and process safety

- Never render directly to a final `.mp4` that a watcher can import.
- Never recursively delete a bundle, scene, or output folder as error recovery.
- Restrict automatic imports to registered bundles and regular files inside `out/`; reject symlink/path escapes.
- Use executable argument arrays, not shell-built command strings.
- Cancel only the worker/process group owned by the operation.
- Do not overwrite the user's open `.blend`; export snapshots to a separate operation directory.
- Keep source media read-only during bundle creation and import.
- Check available disk space before large exports and fail before starting when the requirement is known.

### 10.2 Data consistency

- Atomic JSON rename is required but is not considered sufficient for concurrent read-modify-write.
- Bundle locks protect build/import operations; film locks or revision-checked transactions protect guidance.
- Duplicate filesystem events and repeated MCP calls are normal and must be harmless.
- A crash after video rename but before manifest completion leaves an unlisted file, not an attached clip. A later explicit recovery scan may validate and import it with user visibility.
- A crash after import but before flag cleanup is resolved by the batch idempotency record.
- Audio files and `audio.json` follow the same temporary-name and atomic-publish rules as video. A mix is never used to reconstruct editable clips unless the user explicitly chooses flattened import.
- Timeline import validates the entire audio operation before mutation, uses an expected edit revision, and leaves existing tracks untouched on conflict or failure.

### 10.3 Approvals and secrets

- The offline path sends nothing over the network.
- The connected path uses local stdio by default and does not listen on a network port.
- Paid renders retain the existing server-side price check and add a clear Blender confirmation UI.
- Delete, install, training, settings, and other privileged tools are not exposed as one-click generic actions.
- No Comfy, cloud, Hugging Face, or agent credentials are written into bundles, `.blend` files, custom properties, manifests, or logs.
- Remote render URLs are treated as sensitive transient data and are not persisted in project metadata.

### 10.4 Privacy and diagnostics

- Diagnostics stay local unless the user explicitly exports a support bundle.
- A support bundle contains versions, operation states, sanitized paths, and logs; prompts, media, tokens, signed URLs, and full environment variables are excluded by default.
- No new usage telemetry is required for this integration.

## 11. Delivery phases

Each phase has a usable outcome and a gate. Do not start richer interchange while P0 round-trip failures remain open.

### Phase 0 — Freeze the baseline and contract

**Scope**

- Mark the currently supported fields and behaviors as v1 fixtures.
- Add v2 video schemas, the additive audio and storyboard manifests, compatibility rules, stable IDs, source fingerprints, and batch identity on paper and in shared fixtures.
- Add pure-Python test setup for MCP framing, discovery, shot argument construction, frame/time conversion, VSE placement, storyboard strips, and metadata generation using a fake `bpy` where practical.
- Add a two-scene/two-shot test film with one duplicate display name, non-sequential scene selection, a spoken line, a music cue, and an effect that crosses a shot boundary.
- Record current manual reproduction steps and platform install layouts.

**Files**

- `src/service/blender.js`, `resources/blender/previz_build.py`
- `blender/link/iv_studio_link.py`, `blender/iv_studio/{filmexport,shotexport,mcp_client,launch}.py`
- `test/blender.mjs`, `test/guidance.mjs`, new focused Python/fixture tests following the existing test runner conventions

**Exit gate**

- v1 and v2 fixture compatibility is specified and tested.
- Both export implementations emit the same required identity metadata.
- The storyboard fixture carries three beats, one low-cost model batch, secondary-motion notes, and exact frame ranges.
- No unversioned new writer remains in the round-trip path.

### Phase 1 — Reliable offline round trip

**Scope**

- Implement atomic render batches, media probing, content hashing, idempotent import, path/film validation, durable watcher errors, and per-bundle locks.
- Implement guidance and voice-line revisions with conflict preservation.
- Preserve shot dialogue and other bundled audio in the VSE, render valid previs sound, and restore all audio settings after rendering.
- Generate/cache/review approved per-beat storyboard images with a user-selected low-cost model, then export their manifest, timing, prompts, and provenance.
- Build the dedicated **IVS Storyboard Reference** VSE scene with exact strips, markers, and render isolation; carry secondary-motion notes for the animator.
- Add manual bundle selection for custom/portable data directories.
- Add build cancellation, restart recovery, and persistent per-shot results.
- Run long Link renders in a background worker from a snapshot.

**Exit gate**

- A real two-shot bundle completes export → import into Blender → render → app import → guidance → `shotRequest` reference mode.
- Repeating the same attach request changes nothing and creates no runs.
- Closing IV Studio before a batch, during import, and after import produces the same final state after recovery.
- A partial or invalid MP4 is never attached.
- A changed shot produces **Needs review**, not silent replacement.
- Bundled dialogue starts on the correct frame in one-timeline and split exports, survives previs rendering with one audio track, and is not duplicated on reimport.
- A three-beat shot produces three reviewable low-cost images and three exact VSE strips, with no storyboard imagery in the final 3D render and no unnecessary regeneration of unchanged images.
- The user's pre-existing Blender scene and `.blend` path remain untouched.

### Phase 2 — Production-ready connected add-on

**Scope**

- Implement app-generated launch manifests, capability checks, reconnect/recovery, responsive background previs rendering, safe downloads, and advanced-tool gating.
- Make full-add-on export use the same v2 contract and background worker behavior as Link.
- Persist active job IDs and restore their status after reconnect.
- Complete dialogue, music, sound-effect, ambience, and Library-audio panels with explicit VSE placement and optional shot voice-line attachment.
- Verify local and paid generation flows without weakening server-side approval checks.

**Exit gate**

- Connect, disconnect, reconnect, server crash, app restart, and Blender restart do not duplicate servers, jobs, timers, or outputs.
- Blender remains responsive during MCP I/O and batch rendering.
- A snapshot previs can be sent to `generate_previews`, and a result can be imported to VSE.
- A spoken line, song, and sound effect can each be generated or selected from the Library, previewed, and placed at the requested frame without blocking Blender or overwriting an occupied strip.
- A chosen spoken line becomes the shot's voice-line reference only after confirmation and is used by the next shot request.
- Paid actions show a price and cannot run without the required confirmation.
- Generic destructive tools are unavailable unless advanced mode and the specific confirmation are both provided.

### Phase 3 — Cross-platform release candidate

**Scope**

- Finish app status/conflict UI, diagnostics, install docs, naming, and artifact metadata.
- Add real-Blender automated smoke tests and manual platform checks.
- Package both add-ons, publish checksums, and exercise the exact release artifacts rather than only source files.
- Run the existing full app build and regression suites.

**Exit gate**

- All tests in section 12 pass on the support matrix.
- The app can be built and the Blender page smoke-tested from the packaged app.
- The full add-on connects to the packaged app on each supported install type.
- Installation and the two primary workflows match `blender/README.md` exactly.
- No P0 issue remains open.

### Phase 4 — Better iteration and provenance (P1)

**Scope**

- Re-export only changed shots/scenes.
- Guidance and voice-line history, compare, restore, and deep links.
- Selected-shot rendering, richer actual-camera metadata, disk estimates, thumbnails, and compact activity.
- Export VSE audio arrangements, optional mix/stems, and `audio.json`; import them into a reviewed IV Studio edit revision with timing and conflict validation.
- Reduce duplicated scene-building code after contract tests prove parity.

**Exit gate**

- A user can iterate one shot without rebuilding or reimporting an entire film.
- Every guidance and voice-line revision can be traced to a bundle, batch, source shot fingerprint, and playable asset.
- A dialogue/music/effects arrangement returns to the selected edit at the correct frames, with trims and fades intact, or with explicit rendered-stem fallbacks for unsupported transformations.

### Phase 5 — Optional advanced interchange (P2, separately approved)

Candidates only; none is required for the core integration:

- Standard-format camera/animation exchange such as USD or FBX where it adds value beyond guidance video.
- Asset collection mapping and relinking tools.
- Editorial round trips beyond the existing VSE/export paths.
- Remote render workers with explicit authentication and a separately designed security model.
- Live scene synchronization, only if user research shows file-based iteration is insufficient.

## 12. Verification strategy

### 12.1 Fast unit and contract tests

Run without Blender, ComfyUI, a GPU, or network access.

**Node**

- Existing discovery, version parsing, bundle media copying, progress parsing, scene selection, fake build, watcher, and guidance tests.
- v1/v2 schema validation and unknown-version handling.
- Wrong film, wrong bundle, ambiguous label, duplicate shot, and path escape rejection.
- Atomic output naming and temporary-file ignoring.
- Idempotency across duplicate events, repeated MCP calls, and app restart.
- Partial, empty, unreadable, wrong-duration, and wrong-dimension video handling.
- Guidance and voice-line fingerprint match, mismatch, concurrent update, and restore data.
- Audio-manifest validation, media deduplication, fractional-fps conversion, trims, fades, mute, volume, cross-shot placements, and flattened-mix fallback.
- Storyboard-manifest validation, low-cost model selection/provenance, per-beat prompt/cache fingerprints, missing/stale image handling, zero-based/end-exclusive to Blender frame conversion, and render exclusion.
- Secondary-motion contract validation: motivated response, order, intensity, end stillness, and continuity preservation.
- Target-edit revision conflicts and all-or-nothing audio timeline import.
- Lock acquisition, contention, stale recovery, cancellation, and watcher shutdown.
- IPC validation and packaged resource lookup.

**Python**

- JSON-RPC framing, response errors, notifications, timeout, disconnect, and pending-request cleanup.
- Server-spec discovery from explicit, installed, portable, AppImage, and development layouts.
- Shot context and argument generation for text, frames, reference, continue, H3, LTX, and Seedance.
- Tool-form parsing and destructive/paid confirmation classification.
- Dialogue/music/sound argument construction, result job handling, and explicit VSE placement.
- Frame-versus-time conversion at integer and fractional frame rates, source trims, track collision handling, and long-dialogue warnings.
- Equivalent shot and audio-strip metadata from both film-export implementations.
- Render state restoration, including audio codec and VSE sound settings, after success and injected failure.

### 12.2 Real-Blender automated smoke tests

Use a pinned Blender download in CI and a tiny fixture: two shots, two frames per shot, low resolution, no external models, and no paid services.

Test at least:

- oldest supported Blender, latest supported 4.x, and the evaluated 5.x release before advertising it;
- Windows, macOS, and Linux;
- background scene build and one-timeline output;
- split per-scene output and non-sequential scene numbering;
- Workbench where a display is available and Cycles CPU fallback on truly headless Linux;
- Link registration, import, background render, manifest creation, and clean unregister;
- full add-on registration, packaged MCP connection, tool discovery, snapshot previs, and result import;
- reopening the generated `.blend` and exporting without losing shot or audio-strip metadata;
- voice-line VSE placement at exact frames, audible previs output with no doubled dialogue, and restoration of the user's original audio settings;
- generated or fixture dialogue, music, and sound files imported as sound strips at shot start and playhead;
- `audio.json` export with a trim, fade, muted strip, fractional-fps timeline, and an effect crossing a shot boundary;
- `storyboard.json` import with three beat images, exact VSE strips at frames 1/37/97, markers, metadata, relative media paths, and no reference pixels in the final render;
- actual MP4/WAV/image validation with ffprobe and exact shot mapping in IV Studio.

Real-Blender tests must clean up their processes and temporary directories and must not require an AI model or GPU.

### 12.3 Required end-to-end acceptance scenarios

| Scenario | Expected result |
| --- | --- |
| Clean offline round trip | Two clips import once and attach to their exact shots; Film it sends each as `<Video 1>`. |
| Generate and review storyboard | Three beats produce three draft images with the selected low-cost model; unchanged approved images are not regenerated. |
| Export storyboard to VSE | Three strips begin at frames 1, 37, and 97 in the fixture, cover 36/60/48 frames, and retain prompts, IDs, and secondary-motion notes. |
| Storyboard changes before export | Only affected images become stale; re-export reports image/timing changes and never edits the animator's working file. |
| Render with storyboard references | Reference scene is scrubbable, but no storyboard strip appears in the final 3D render or AI guidance video. |
| Secondary-motion handoff | Beat notes preserve cause, delayed response, settling, and continuity; no random mannequin motion is added. |
| Dialogue in one timeline and split scenes | Each voice strip starts at its shot's exact frame and renders once in the previs mix. |
| Generate and place audio | Speech, music, and a sound effect appear only after the user selects placement, at the requested track/frame, with source IDs intact. |
| Dialogue longer than its shot | The UI shows overflow and asks for trim/overflow/duration choice; speech is never silently stretched. |
| Audio return to edit | Copied sources and placements import into the selected edit at exact frames; repeated import does not duplicate media or clips. |
| Unsupported audio transformation | Export offers a labeled stem/mix fallback and never silently drops the transformation. |
| App closed during Blender render | Completed batch is found on next launch; no user flag editing or duplicate import. |
| Blender closed during render | Temporary output is not imported; retry renders only incomplete shots. |
| Duplicate watcher events | One run and one guidance revision per clip. |
| Rerender one shot | New batch and revision for that shot only; other shots unchanged. |
| Source shot edited after export | Clip imports, guidance waits for review. |
| Guidance or shot voice changed in another process | Revision conflict is preserved and visible; no lost update. |
| Target edit changed before audio import | Import stops before mutation and shows a review; newer timeline work is preserved. |
| Missing/renamed media | Clear per-shot or per-audio-clip error and recovery action; other valid items can still import. |
| Wrong or malicious manifest path | Rejected before reading or attaching the file. |
| Server stops during connected work | Pending calls fail clearly; reconnect restores known jobs without duplicates. |
| Unsaved Blender scene | User chooses snapshot/save behavior; current `.blend` is never silently overwritten. |
| Cancel batch | Owned worker stops, scene state is restored, partial files remain excluded. |
| Paid Seedance request | Price is shown and confirmed; server rejects missing or insufficient confirmation. |
| Portable/custom data folder | Manual bundle selection and launch manifest work without default config paths. |
| Old bundle/new app and new bundle/old add-on | Supported v1 import works; unsupported newer schema gives an upgrade message. |

### 12.4 Standard regression and packaging commands

Run on the final change set:

```bash
node test/blender.mjs
node test/guidance.mjs
npm run test
npm run test:all
npm run build
npm run dist:blender
```

Also run the real-Blender smoke suite and install the generated artifacts. Inspect the zip contents to ensure no `__pycache__`, `.pyc`, test output, credentials, or local paths are shipped.

## 13. Compatibility and release plan

### 13.1 Support policy

- The current add-ons declare Blender 4.1 or newer. Keep that declaration only for versions exercised by tests; do not interpret it as automatic support for every future major release.
- Test the minimum supported version and each supported major line. Publish the exact tested matrix in release notes.
- Support current Windows, macOS, and Linux app targets. Treat AppImage, portable data, and custom data paths as separate launch/discovery cases.
- Python code remains standard-library-only inside Blender; no pip install step and no bundled third-party Python runtime.

### 13.2 Versioning

Track four related but distinct versions:

- app version;
- full add-on version;
- Link add-on version;
- bundle/manifest schema version.

App and add-on releases may move together for convenience, but schema compatibility is negotiated independently. Update the single-file Link version through the same packaging source of truth as the full add-on instead of relying on a manual edit.

### 13.3 Artifacts and documentation

For each release:

- `techlit-studio-blender-<version>.zip`
- `iv_studio_link.py` (or a versioned release asset with an install-safe module name)
- SHA-256 checksums
- tested Blender/app compatibility notes
- install, upgrade, uninstall, troubleshooting, and privacy sections in `blender/README.md`
- a short migration note whenever bundle schema or guidance storage changes

The app's **Show add-on files** action must expose the exact matching artifacts. Do not silently download or install add-ons.

## 14. Observability and support

Use structured local operation events with operation ID, bundle ID, batch ID, shot ID, duration, status, and sanitized error category.

Minimum diagnostics:

- app/add-on/Blender/schema versions;
- selected executable and discovery source;
- worker start, progress, exit code, cancellation, and log tail;
- watcher scan start/end and per-shot import result;
- lock wait/conflict and revision conflict;
- ffprobe validation summary;
- MCP connect/disconnect and job recovery counts.

Logs must not contain full prompts by default, API keys, authorization headers, signed download URLs, or entire environment blocks. The UI links to the relevant operation log and gives a safe copy-diagnostics action.

## 15. Performance and scale targets

Measure on reference machines rather than promising render times, which depend on Blender scenes and hardware.

- MCP and filesystem callbacks never perform blocking I/O on Blender's main thread.
- Normal sidebar redraw and command submission remain responsive while a worker renders.
- Bundle export streams or batches media work and reports progress; it does not hold the Electron renderer while copying large takes.
- Watchers process only changed bundles and completed batches, not every export on every event.
- Hashing/probing is bounded and cancellable; Library caches have explicit limits.
- A 100-shot export remains navigable, supports selected-scene export, and has per-shot progress without creating 100 concurrent workers.
- Default to one Blender render worker per data folder; parallelism is a later, measured option.

## 16. Main risks and mitigations

| Risk | Impact | Mitigation |
| --- | --- | --- |
| Watcher imports a partially written MP4 | Broken guidance or failed AI render | Temporary names, atomic publish, manifest-last transaction, ffprobe validation. |
| Storyboard strips leak into output or map to the wrong beat | Animator renders reference cards or follows wrong timing | Dedicated reference scene, render-exclusion tests, stable beat IDs, exact frame-contract tests. |
| Story edits regenerate every image | Unnecessary cost and visual discontinuity | Source fingerprints, content cache, per-beat stale states, explicit retry/approval. |
| Filename-only or wrong-film matching | Clip attached to the wrong shot | Stable IDs, bundle/film verification, unique-label fallback only for v1. |
| Duplicate events or retries | Duplicate runs and repeated guidance changes | Batch identity, content hash, durable idempotency records. |
| Source edits during offline work | User loses a newer choice | Source fingerprints, revision checks, Needs review state. |
| App and MCP process both write film JSON | Lost updates | Per-film transaction/lock protocol in addition to atomic rename. |
| Long renders block Blender | App appears crashed; work is lost | Background Blender worker on a snapshot; main-thread-only `bpy`. |
| Add-on/app/schema mismatch | Cryptic Python or tool errors | Capability tool, explicit compatibility UI, additive versioned contracts. |
| Installed/portable server not found | Full add-on cannot connect | App-generated launch manifest, explicit override, packaged-layout tests. |
| Two export builders drift | Files from different paths cannot round-trip | Shared contract fixtures, shared helpers, metadata parity tests. |
| Audio drifts, doubles, or loses edits | Dialogue lip-sync and the cut become unreliable | Exact frame/fps-base contract, strip IDs, one-mix rendering, revision-checked edit import, audible real-Blender tests. |
| Generic MCP tool runner exposes dangerous actions | Accidental deletion, spend, or settings changes | Advanced default-off panel, action classification, specific confirmations. |
| Real Blender behavior differs from fake tests | Release passes unit tests but fails for users | Pinned real-Blender CI and manual release-artifact checks. |
| Scope expands into full 3D synchronization | Core loop remains unstable | Enforce phase boundaries and the stated non-goals. |

## 17. Definition of done for the production release

The integration is done only when all of the following are true:

- The offline and connected primary workflows work end to end with real release artifacts.
- Approved beats generate reviewable low-cost storyboard images with user-selected model provenance, caching, and selective regeneration.
- The dedicated storyboard VSE scene preserves exact frame ranges, stable beat identity, prompts, and secondary-motion notes, and no reference image enters the 3D render.
- Stable shot identity survives scene selection, split export, rename, rerender, and restart.
- Dialogue remains frame-accurate in both layouts; speech, music, effects, ambience, and Library audio can be previewed and deliberately placed in the VSE.
- No partial media, ambiguous clip, stale guidance/voice line, or wrong-film output can attach silently.
- Duplicate video or audio import attempts are harmless and visible as already processed.
- Existing Blender scenes and current IV Studio guidance are preserved on failure and conflict.
- Long renders and MCP calls do not block Blender's main thread.
- App and MCP access to the same film cannot lose updates.
- Paid and destructive actions have enforceable confirmation behavior.
- Custom, portable, and packaged data/install layouts are covered.
- Fast regression suites, app build, add-on packaging, and the real-Blender support matrix pass.
- Installation and troubleshooting documentation matches the tested product.
- No P0 acceptance scenario or release artifact check is waived to ship richer P1/P2 features.

## 18. Assumptions and settled decisions

These assumptions settle the planning questions without blocking implementation:

- The existing bundle and MCP work is the foundation; a new transport is not needed.
- The offline Link workflow is the smallest reliable release and receives hardening first.
- Rendered video remains the AI guidance medium; native camera/geometry interchange is supplementary.
- Audio generation and VSE placement are P0 connected-add-on features; editable Blender-to-IV-Studio audio timeline return is P1, while P0 preserves bundled dialogue in both paths.
- Per-beat storyboard generation and its render-isolated VSE reference scene are P0 for the approved story-to-Blender workflow; the image model is user-selectable and separate from the video model.
- Secondary motion is transported as creative direction and optional simple previs keyframes, not as an expectation that greybox mannequins reproduce cloth, facial, or material realism.
- Automatic attachment is allowed only because the user explicitly chose **Export to IV Studio**, and only when revision checks pass.
- Audio timeline import always requires an explicit target edit and revision check; folder watching never mutates an edit by itself.
- Valid media imports even when guidance attachment requires review.
- Bundles are snapshots, not live-linked project files.
- Standard-library Python and local stdio remain hard constraints for the add-ons.
- Blender 4.1+ is the current declared baseline, but advertised support is limited to tested versions.
- No release dates or engineering estimates are assigned here; phase exit gates determine readiness.
- Current working-tree changes are treated as the baseline to review and harden, not as already shipped behavior.
