# AI Movie Studio Story Builder and Blender Workflow — User Manual

**Status:** Pre-implementation guide and acceptance reference
**Based on:** `gaps.md`, `blenderintegration.md`, and `instructions.md`

> This manual describes the intended Story Builder, storyboard, video, and Blender workflows. These features have not all been implemented yet. Use it as the expected user experience during development and acceptance testing. Existing features and labels may differ until implementation is complete.

## 1. What you can make

The intended workflow takes you from an idea to a finished film through two production paths:

### Direct AI video

```text
Story → scenes and shots → timed beats → storyboard images → AI video takes → edit → export
```

### Blender-assisted video

```text
Story → storyboard images → Blender VSE references → 3D animation/previs
      → guidance clips → AI video takes or edited film
```

You stay in control of the story, performances, references, model choices, approvals, and final cut. AI proposes material; it does not silently replace your approved work.

## 2. Important terms

| Term | Meaning |
| --- | --- |
| Act | A large story division containing scenes. |
| Scene | A dramatic unit in a place and time, containing shots. |
| Shot | One camera setup or generated clip with a purpose and duration. |
| Beat | One timed moment inside a shot: an action, reaction, camera change, line, or sound cue. |
| Storyboard | Reviewed still images representing your shots and beats. |
| Reference image | A planning image, not a final video frame. |
| Previs | A rough 3D animation used to plan staging, camera, action, and timing. |
| Guidance video | A previs clip given to H3 so it follows camera movement and blocking, not the previs's grey appearance. |
| Take | One generated version of a shot. You review takes before selecting one. |
| Revision | A saved version of a story, shot, image, or other artifact. |
| Approved | A revision you have accepted for the next production step. |
| Locked | Content protected from AI, templates, and bulk edits. |
| Stale | An artifact whose source changed. It is still available, but may need regeneration or review. |
| VSE | Blender's Video Sequencer Editor, used here to show storyboard images and audio at exact times. |

## 3. The complete workflow at a glance

1. Create or import a story.
2. Edit acts, scenes, shots, and beats in **Story Builder**.
3. Add characters, locations, camera direction, acting, sound, and references.
4. Finalize a story revision.
5. Select a low-cost image model and generate storyboard images.
6. Review and approve the storyboard.
7. Choose **Generate video** or **Export to Blender**.
8. Review generated takes or Blender previs.
9. Assemble, edit, mix, review, and export the film.

## 4. Story Builder workspace

The intended workspace has five main areas:

- **Story Navigator:** acts, scenes, shots, filters, and status indicators.
- **Workspace:** outline, manuscript, screenplay, scene, or shot editing.
- **Inspector:** detailed story, camera, performance, continuity, audio, reference, prompt, and history fields.
- **Preview:** storyboard, animatic, selected take, or continuity comparison.
- **Timeline:** scene shots or the selected shot's beats.

Panels can be resized or collapsed. Selecting a scene, shot, or beat updates every area together.

### Status indicators

- **Draft:** still being written.
- **In review:** ready for evaluation.
- **Approved:** accepted for the next stage.
- **Locked:** protected from AI and bulk edits.
- **Changed:** content changed after approval.
- **Stale:** a source changed and the artifact may need updating.
- **Conflict:** another window or process changed the same content and needs your decision.

Color is accompanied by labels or icons, so you do not need to rely on color alone.

## 5. Creating and editing a story

### Start from your preferred method

- Generate an outline from an idea.
- Start with an empty structure.
- Import a Fountain or text screenplay.
- Paste and edit an existing treatment.

### Edit the structure

Use the navigator and workspace to:

- add, duplicate, reorder, split, merge, or remove acts and scenes;
- edit headings, locations, time, cast, and story purpose;
- define the scene's objective, obstacle, stakes, turn, and emotional change;
- link setup and payoff information;
- record incoming and outgoing continuity;
- apply a coverage plan or build shots manually.

Removing a scene or shot removes it from the production plan but does not delete generated media from the Library.

### Use AI safely

AI commands operate on your selected beat, shot, scene, act, or story. Examples include:

- draft scenes or shots;
- strengthen causality;
- clarify a character's objective;
- shorten dialogue;
- add a reaction or cutaway;
- simplify an overloaded shot;
- propose alternate coverage.

AI returns a **proposed change set**, not an immediate rewrite. Before applying it, you can inspect:

- before and after text;
- added, removed, and reordered items;
- the writer's assumptions;
- fields protected by locks;
- prompts, storyboard images, sketches, or takes that would become stale.

You can accept all changes, accept selected changes, edit them, regenerate the proposal, or discard it.

If you continue editing while AI works, its proposal is checked against your newer revision rather than overwriting it.

## 6. Editing shots

A shot can be edited in the board, table, or inspector.

### Story and action

Define:

- why the shot exists;
- what the character wants;
- what prevents it;
- what the audience learns;
- what changes emotionally or physically;
- the opening state, ordered action, and ending state.

### Camera

Available creative controls include:

- shot size and design: wide, medium, close-up, insert, single, two-shot, group, over-the-shoulder, reaction, master, and POV;
- angle and orientation: eye level, high, low, overhead, front, three-quarter, profile, rear, and Dutch;
- lens and focus: focal length, shallow/deep focus, and rack focus;
- composition: thirds, centered, negative space, leading lines, layers, silhouette, and look-room;
- movement: static, pan, tilt, dolly, truck, pedestal, arc, tracking, zoom, handheld, roll, crane, gimbal, or drone;
- movement direction, amplitude, speed, target, and motivation.

Use one primary camera move for a short generated shot unless you have a proven motion reference.

### Performance

Describe playable behavior rather than abstract emotion:

- objective and action verb;
- subtext;
- emotional start, trigger, and end;
- intensity;
- posture, weight, gesture, hands, and eye behavior;
- vocal pace, tone, cadence, and pauses;
- listening and reaction delay;
- final pose and continuity state.

Instead of “Mara is sad and cinematic,” write:

> Mara stops folding the letter, looks away, exhales, and answers after a short pause.

### Continuity and references

Check:

- screen direction and eyelines;
- entrances and exits;
- character and prop positions;
- wardrobe and appearance;
- light direction, time, and weather;
- incoming and outgoing emotional states;
- identity, location, motion, style, and audio reference roles.

References have different jobs. A face reference does not automatically lock clothing; a previs clip does not automatically lock the final look.

## 7. Editing beats in the timeline

Select a shot to open its beat timeline.

### Timeline tracks

- Action and blocking
- Performance and secondary motion
- Camera and focus
- Dialogue and voice
- Lighting and atmosphere
- Sound, foley, and music
- Motion principles
- Continuity and handoffs
- Review notes

Hiding a track only changes the display; it does not remove that direction from the prompt.

### Beat operations

You can:

- add a beat at the playhead;
- move or trim a beat;
- split at the playhead;
- duplicate, merge, or delete beats;
- copy compatible beats between shots;
- convert a beat into a separate shot;
- zoom to the shot or selection;
- use numeric time fields instead of dragging.

The editor works in whole frames and prevents invalid overlaps. Current shot contracts support up to five beats.

### Changing shot duration

Choose an explicit policy:

- **Keep beat timings:** preserve existing positions and show overflow if necessary.
- **Ripple later beats:** move later beats while preserving their durations.
- **Scale all beats:** preview proportional timing changes.
- **Keep end fixed:** preserve the shot's ending.
- **Split into another shot:** recommended when the content no longer fits.

Dialogue is never silently sped up to fit. If a line is too long, trim it, allow more time, or split the shot.

### Playback

Use the preview and playhead to inspect:

- the current storyboard frame;
- the active beat and its fields;
- dialogue and audio timing;
- incoming and outgoing continuity;
- selected takes when available.

## 8. Making movement natural with secondary motion

Secondary movement is the response around the main action. It should have a cause, happen after the action, and settle.

### Useful responses

- shoulders settling after a stop;
- fingers tightening and releasing around an object;
- bag handles swinging after the bag lands;
- clothing settling after body movement;
- hair following a head turn;
- paper bending beneath fingers;
- a delayed blink or breath while listening;
- a puddle rippling after a footstep;
- curtains reacting to a closing door.

Use the sequence:

```text
Intention → anticipation → primary action → delayed response → settling → stillness
```

### Intensity options

| Setting | Use |
| --- | --- |
| Controlled | No additional secondary direction; useful for exact choreography and continuity-critical shots. |
| Subtle | Breathing, small settling, and occasional eye or hand behavior; best for restrained dialogue. |
| Natural | One body response plus one material or environmental response; general live action. |
| Expressive | Clear follow-through and broader behavior for animation, comedy, or heightened action. |

Use only one or two meaningful responses per beat. Constant blinking, nodding, hair movement, and camera shake does not look natural.

Example:

> Mara lowers the bag. The handles swing once after it lands, her coat settles, and she releases her fingers slowly. She then holds still and looks at her brother.

## 9. Finalizing the story

Select **Finalize story & generate storyboard** when the story is ready.

AI Movie Studio checks:

- scene, shot, and beat structure;
- timing and engine limits;
- characters, locations, dialogue, and references;
- continuity warnings;
- missing assets;
- storyboard image count and expected time/cost.

Finalizing records the source revision. You can still edit the story later, but affected prompts and images become stale instead of being replaced silently.

## 10. Generating the storyboard

### Model and generation options

| Option | Recommended starting choice |
| --- | --- |
| Image model | Least expensive suitable model already set up on your machine |
| Quality | Reference draft: one low-resolution image per beat, no finishing |
| Coverage | One image per beat |
| Scope | All beats needing images |
| Aspect ratio | Film aspect ratio |
| References | Approved character, location, wardrobe, and style references |
| Execution | Local when ready; cloud only with your approval and cost confirmation |

The model selector shows readiness, local/cloud availability, relative speed/cost, reference support, and missing setup.

The storyboard image model is independent of the later video model. Choosing a low-cost image model does not restrict you to the same model for video.

### What each image represents

A beat image captures one clear moment using:

- the scene and location;
- shot framing and composition;
- character positions, pose, expression, and eyeline;
- action and prop state;
- lighting and mood;
- approved visual references.

Camera motion becomes a static composition. Labels, timestamps, arrows, and borders stay outside the generated pixels.

### Review and approval

Use the contact sheet, timeline, and inspector to:

- open and compare images;
- regenerate one image;
- edit its prompt;
- retry with another model;
- restore an earlier version;
- approve the storyboard.

Unchanged approved images are cached and are not generated again. Editing one beat marks only that beat's image stale.

## 11. Generating video directly

Select **Generate video** after approving the storyboard.

### Main options

| Option | What to choose |
| --- | --- |
| Scope | Selected shot, scene, act, missing/stale shots, or film |
| Video model | H3 by default; Seedance or LTX where compatible |
| Mode | Text, first frame, first+last frame, references, or continuation |
| Storyboard use | None, first frame, last frame, or selected reference |
| Duration | Inherited from the shot, with engine-limit validation |
| Quality | Quality, Balanced, Fast, or Low Memory |
| Takes | Usually 1–3 per shot |
| Seed | Fixed, inherited, or new per take |
| Prompt | Compiled, manually edited, or verbatim |
| Characters | Cast, LoRA/RefMod, wardrobe, and identity references |
| Camera/performance | Approved shot and beat direction |
| Audio | Exact dialogue, voice lines, ambience, effects, and score direction |
| Destination | Local or approved cloud provider |
| Finishing | Preview, DLSS, SeedVR2, upscale, frame generation, or face refinement where supported |

Only deliberately selected storyboard images become video references. All beat images are not attached automatically.

Recommended first attempt:

```text
H3 + approved shot contract + first-beat image as first frame
+ Balanced + two takes + original dialogue and sound
```

Review the actual motion, performance, dialogue, continuity, and sound before selecting a take.

## 12. Exporting to Blender

Select **Export to Blender** when a 3D animator will create the staging, cameras, or previs. AI video generation is not required first.

### What the bundle contains

- approved story, shot, and beat data;
- stable IDs and source revisions;
- approved storyboard images;
- exact fps and frame ranges;
- prompts and image-model provenance;
- character and location references;
- dialogue and audio;
- secondary-motion and continuity notes;
- the trusted scene-building configuration.

The bundle is data. Blender uses the installed add-on's trusted builder rather than executing Python supplied by the bundle.

## 13. Using the storyboard in Blender

Blender creates a dedicated **IVS Storyboard Reference** VSE scene beside the working scene.

For each beat you get:

- one image strip covering the beat's exact frame range;
- shot and beat markers;
- the beat's action, prompt, camera, performance, and continuity metadata;
- secondary-motion notes;
- optional dialogue and guide-audio strips.

Example for a six-second shot at 24 fps:

| Beat | VSE start | Frames covered |
| --- | --- | --- |
| Beat 1 | Frame 1 | 1–36 |
| Beat 2 | Frame 37 | 37–96 |
| Beat 3 | Frame 97 | 97–144 |

### Animator workflow

1. Open the generated working `.blend`.
2. Use the Scene selector to switch between **IVS Storyboard Reference** and the working scene.
3. Scrub the reference timeline to understand the intended composition and action.
4. Build the set, characters, cameras, blocking, performance, and timing in the working scene.
5. Render only the working 3D scene.

The reference images are labeled **Reference only — not final frames**. They must not appear in the final 3D render. An optional `REF_STORYBOARD` channel in the working VSE is muted and excluded from rendering by default.

## 14. Returning previs to AI Movie Studio

After rendering the actual 3D animation:

1. Select **Export to AI Movie Studio** in Blender.
2. AI Movie Studio validates the completed clips and manifest.
3. Each clip is matched by its bundle and shot ID.
4. Duplicate clips are not imported again.
5. If the shot or guidance changed, you review the conflict rather than losing the newer choice.
6. Approved clips become the shots' guidance videos.

When generating AI video from Blender previs, H3 is instructed to follow the **camera path, framing, blocking, and timing**, not the mannequin appearance or grey lighting.

Performance, lighting, material response, sound, and secondary motion come from the original shot contract.

## 15. Using Blender on another PC

### Portable workflow — no live connection required

1. Export the self-contained bundle zip on the AI Movie Studio PC.
2. Transfer it using a shared drive, USB, or your chosen file-sync service.
3. Import it through AI Movie Studio Link on the Blender PC.
4. Keep the bundle folder structure intact so relative media paths continue working.
5. Render the 3D previs.
6. Return the completed bundle or its `out/` folder.
7. Select **Check for new renders** in AI Movie Studio.

Do not rely on live folder watching across network shares. The explicit return scan validates the completed manifest and clips.

### Paired worker workflow — planned optional feature

A future paired worker can provide:

- LAN pairing with approval on both PCs;
- resumable, hash-verified transfer;
- live shot progress and logs;
- cancellation, retry, and offline recovery;
- animator questions and director responses;
- automatic validated return.

The Blender PC does not need your AI credentials. It receives only the required production assets. Remote workers are not given arbitrary shell access or unrestricted MCP tools.

## 16. Audio in Blender

The connected add-on is intended to support:

- spoken lines in character voices;
- songs and instrumentals;
- sound effects, ambience, and loops;
- existing audio from the AI Movie Studio Library;
- preview before placement;
- VSE placement at shot start, playhead, or selected-strip replacement.

Generated audio does not change the VSE until you choose a result and placement.

For a spoken result, **Use as shot voice** attaches it to the shot after confirmation. Previous voice lines remain recoverable.

When exporting audio back to AI Movie Studio, you select the target edit and review timing, trims, fades, volume, unsupported transformations, and conflicts before anything changes.

## 17. Revisions, locks, and stale content

### Locks

Lock any creative choice you do not want AI or templates to change, including:

- dialogue;
- identity and wardrobe;
- approved camera direction;
- performance;
- continuity rules;
- selected references;
- storyboard images.

### Stale content

Stale does not mean deleted. It means a source changed.

Examples:

- action changed → prompt and storyboard may be stale;
- dialogue changed → recorded voice may be stale;
- beat duration changed → storyboard timing and VSE range may be stale;
- story revision changed → returned Blender guidance may need review.

Re-exporting to Blender creates a new bundle revision. It never silently overwrites the animator's working file.

### Restoring

Restoring an earlier revision creates a new revision and preserves the work made afterward. Generated media remains available in the Library.

## 18. Keyboard controls

| Command | Action |
| --- | --- |
| Ctrl/Cmd+Z | Undo |
| Ctrl/Cmd+Shift+Z | Redo |
| Space | Play/pause |
| J / K / L | Reverse / pause / forward |
| Left / Right | Previous/next frame |
| Shift+Left / Shift+Right | Previous/next beat or shot boundary |
| I / O | Set beat in/out or preview range |
| S | Split at playhead |
| D | Duplicate selection |
| Delete / Backspace | Remove selection with confirmation where needed |
| Ctrl/Cmd+F | Find in story |
| / or Ctrl/Cmd+K | Command palette |
| F | Focus selected scene or shot |
| ? | Show shortcuts |
| Escape | Cancel current gesture or close drawer |

Every drag, reorder, and trim operation also has button and numeric-input alternatives.

## 19. Troubleshooting

### AI changed something I did not want

Discard the pending change set, accept only selected operations, or restore the earlier revision. Lock fields that should remain fixed.

### The storyboard does not match my story edit

The image is stale, not automatically replaced. Review the changed beat and regenerate only its image.

### A character or location changes between images

Check the approved identity/location references and their roles. Regenerate only the affected beats, and avoid changing multiple variables at once.

### A video uses too many references

Select only the storyboard images and references required for that shot. Reference slots are not assigned automatically.

### Storyboard images appear in the Blender render

You are rendering with reference strips enabled. Render the working 3D scene, and keep `REF_STORYBOARD` muted and excluded. Do not render the dedicated storyboard reference scene as the final output.

### VSE timing looks wrong

Confirm the film's fps and fps-base match the VSE scene. Beat frames are zero-based/end-exclusive in the manifest and converted to one-based Blender strips.

### Media is missing on another PC

Keep the complete bundle folder structure and use the missing-media/relink interface. Do not move individual files out of `media/`.

### A returned clip will not attach

Check whether it is partial, invalid, from the wrong bundle, or from an older story revision. Valid clips remain available even when guidance requires review.

### Repeating an import creates concern about duplicates

Completed batches are idempotent: repeating a watcher event or attach request returns the existing result instead of importing another copy.

### Blender becomes unresponsive during rendering

Long renders should run in a separate worker against a snapshot. Cancel the owned worker if necessary; your current `.blend` should remain intact.

### A second PC cannot connect

Use the portable bundle workflow without a connection. For a paired worker, check approval, LAN access, add-on version, Blender version, and bundle-schema compatibility.

## 20. Privacy, cost, and safety

- Storyboard generation can run locally with a compatible installed model.
- Cloud execution and paid video generation show cost/readiness before starting.
- No paid fallback model is selected silently.
- Bundles contain production assets and metadata, not your AI credentials.
- Do not place API keys or private credentials in prompts, notes, or Blender text blocks.
- Bundle imports validate paths and manifests and do not execute transferred Python.
- Duplicate imports and paid actions are designed to be safe to retry.
- Keep proof of performer consent and asset licenses with your production records.

## 21. Recommended first test project

Use a short scene with one location, two characters, two shots, and three beats in one shot:

1. Write and approve the scene.
2. Add a short line of dialogue and a silent reaction.
3. Add one secondary response, such as a bag handle swinging after the bag lands.
4. Finalize the story.
5. Generate three low-cost storyboard images.
6. Regenerate one image and approve your preferred version.
7. Generate two direct video takes and compare them.
8. Export the same storyboard to Blender.
9. Verify the three VSE strips and their timing.
10. Render a short 3D previs and return it to AI Movie Studio.
11. Verify that the clip attaches to the correct shot and contains no storyboard imagery.
12. Edit one beat and confirm only that beat becomes stale.

This test exercises the core workflow without the cost and complexity of a feature-length production.

## 22. Frequently asked questions

### Do I need Blender to generate AI video?

No. Use the direct video path. Blender is optional when you need 3D staging, camera planning, or an animator's previs.

### Do I need AI video before exporting to Blender?

No. Storyboard images and production data are enough for the animator.

### Are storyboard images final video frames?

No. They are reference images. You deliberately choose whether one becomes a first/last/reference image for video.

### Does the low-cost image model limit video quality?

No. Storyboard and video models are separate choices. Video fidelity depends on the video model, references, settings, and finishing path.

### Can I edit the story after storyboard approval?

Yes. Only affected artifacts become stale. Your existing images and takes remain available.

### Can AI overwrite approved work while it generates a proposal?

No. Proposals are reviewed against the base revision and your locks before any operation is applied.

### Can another animator work on a second PC?

Yes, using the portable bundle workflow. A paired live worker is a planned optional enhancement.

### Can the animator's file be overwritten by re-export?

No. Re-export creates another bundle revision and leaves the working `.blend` alone.

### Will grey mannequins determine the final AI video's appearance?

No. Previs guides camera and blocking. The final look, identity, lighting, acting, and materials come from the shot's creative contract and references.

## 23. Support information to collect

When reporting a problem, include:

- AI Movie Studio and add-on versions;
- Blender version and operating system;
- story/shot/beat ID and revision;
- selected image/video model;
- bundle ID and storyboard revision for Blender work;
- exact action that failed;
- sanitized error message and operation log;
- whether the issue occurs locally, on another PC, or both.

Do not include credentials, signed URLs, private media, or full environment variables in support reports.
