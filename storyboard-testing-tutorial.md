# Tutorial: Test Story Builder, Storyboard Images, Video, and Blender VSE

This tutorial exercises the workflow implemented in commit `04b7687`:

```text
Story Builder → per-beat storyboard images → direct video
                                      → Blender VSE reference
```

Use a small test project. Do not start with a film you care about.

## 1. What you need

### Required for the basic test

- Node.js 22.2 or newer
- The IV Studio repository at commit `04b7687` or newer
- Dependencies installed with `npm install`

### Required for real storyboard images

- A working ComfyUI setup
- At least one **ready** image model in IV Studio
- Z-Image Turbo is preferred when available; another ready model works too

Check model readiness in **Create → Image** or **Settings → Setup**. A model is ready only when its checkpoint and required support files/nodes are available.

### Required for direct AI video

- A working video-generation setup, normally MiniMax H3
- A working ComfyUI configuration and the required video models
- A local GPU or an approved cloud provider

You can test storyboard generation without generating video.

### Required for Blender VSE testing

- Blender 4.1 or newer installed
- The IV Studio Blender add-on or the single-file Link add-on

Build the add-ons from the repository root:

```bash
npm run dist:blender
```

This creates:

```text
dist/techlit-studio-blender-1.1.25.zip
dist/iv_studio_link.py
```

Install either the zip or the single `.py` file in Blender through **Edit → Preferences → Add-ons → Install from Disk**.

## 2. Start IV Studio

From the repository root:

```bash
npm run dev
```

If you want to verify the production build instead:

```bash
npm run build
npm start
```

Wait for the application window to open. If ComfyUI is not ready yet, you can still create and edit the story.

## 3. Create a small test film

Open **Projects** and create a film named:

```text
Storyboard Test Film
```

Use a 16:9 aspect ratio and a short target duration.

You do not need to generate a complete script. The test can be built manually in Story Builder.

## 4. Open Story Builder

Select **Story Builder** in the left sidebar.

Choose **Storyboard Test Film** in the film selector.

The workspace contains:

- story/scene/shot navigation on the left;
- scene and shot editing in the center;
- storyboard model and image controls on the right;
- a timed beat editor below the shot fields.

## 5. Add a scene and shot

If the film is empty:

1. Click **+ Scene**.
2. Select the new scene.
3. Click **+ Shot** beside its shots.
4. Set the scene heading to:

```text
EXT. BUS STOP - NIGHT
```

Edit the shot fields:

**Action**

```text
Mara lowers her packed bag and looks at Dev.
```

**Camera**

```text
Medium close-up, eye level, static
```

**Ends with / handoff**

```text
The bag rests beside Mara's left foot; she maintains eye contact with Dev.
```

**Speaker**

```text
Mara
```

**Exact dialogue**

```text
I am home.
```

**Seconds**

```text
6
```

**H3 prompt**

```text
integrated_multimodal_description: [Shot 1] Live-action, a medium close-up at eye level frames Mara beside a rainy bus shelter at night. She lowers a packed bag to the ground and looks at Dev. Soft warm shelter light mixes with cool blue street light. The camera remains static as her expression settles into restrained resolution. Mara says with a quiet, measured voice (S1): <d>[English] I am home.</d>

overall_soundscape: Rain taps against the shelter roof and distant traffic passes. The bag handles rustle and the bag lands softly on the pavement.

non_diegetic_music: N/A
```

The prompt is required for the direct-video test. You can create storyboard images without it, but `Productions.createRequest()` refuses a shot with no prompt.

## 6. Test beat editing

The shot initially has one six-second beat.

Try these operations:

1. Select the beat and click **Split**.
   - It becomes two beats with valid, non-overlapping times.
2. Select the second beat and click **Copy**.
   - The beat is duplicated into a neighboring time range.
3. Click **↑** or **↓**.
   - The selected beat changes its time slot.
4. Edit the action for one beat:

```text
The bag handles swing once after landing. Mara's coat settles and she becomes still.
```

5. Add this secondary-motion response in the secondary-motion column:

```text
Bag handles swing once after landing; coat settles, then stillness.
```

6. Remove the extra beat with **×** if you want a simpler test.

Expected result:

- beats remain inside the shot duration;
- no two beats overlap;
- each edit saves through the production service;
- the production revision increases;
- selecting different beats updates the storyboard inspector.

## 7. Test the AI proposal review

If you have a prompt writer configured:

1. Enter this direction in **Direct this shot with AI**:

```text
Keep the action simple. Mara changes from guarded to resolved while Dev listens. Preserve the exact dialogue.
```

2. Click **Propose plan**.
3. Inspect the before/after diff.
4. Click **Discard** first and confirm nothing changes.
5. Generate another proposal if desired and click **Accept plan**.

Expected result:

- the proposal appears before any mutation;
- accepting it creates a new revision;
- discarding it does not change the shot;
- locked/current fields are not silently replaced by unrelated content.

Do not continue if the AI writer is unavailable. This does not block storyboard generation.

## 8. Generate storyboard images

In the right-hand **Storyboard** panel:

1. Open **Image model**.
2. Select a ready model. Z-Image Turbo is preferred when ready.
3. Click **Finalize & generate missing**.

Expected result:

- generation starts in the background;
- the status shows generating/running;
- each beat gets its own generation job;
- completed images become **ready**;
- a failed beat shows an error without deleting successful images.

If every beat shows an error, open the error text and check the selected model's setup. Do not retry the whole batch blindly; use **Regenerate beat** for the failed one.

### Verify caching

After all images are ready:

1. Click **Finalize & generate missing** again without changing anything.
2. It should report that there is nothing to generate rather than generating every image again.

### Verify selective regeneration

1. Change the action of one beat.
2. That beat's image becomes **stale**.
3. Other beat images remain ready.
4. Click **Regenerate beat** for only that beat.

Expected result: only the changed beat is regenerated.

## 9. Review and approve images

For each beat:

1. Select the beat.
2. Inspect its image and prompt.
3. Click **Approve image** when satisfied.
4. Use **Regenerate beat** if you want another version.

After reviewing the images, click **Approve storyboard**.

Expected result:

- approved images retain model and prompt provenance;
- stale images cannot be approved;
- the storyboard status changes to approved.

## 10. Test the direct-video handoff

Select a beat with an approved image.

Click **Use image & generate video**.

Expected result:

1. The selected image becomes the shot's current first-frame/sketch image.
2. IV Studio builds the real shot request through `Productions.createRequest()`.
3. Create opens with that shot's prompt, settings, and media.
4. The request uses **First / last frame** mode with the selected storyboard image as picture media.

If you have a working video setup, start one or two preview takes and review them. If not, stop after confirming the Create request; the handoff itself is already covered by the service test.

Do not proceed if the shot has no prompt. Return to Story Builder and add the H3 prompt from step 5.

## 11. Export the bundle to Blender

Story Builder's **Export to Blender** button opens the Blender page. It does not export immediately.

On the **Blender** page:

1. Select **Storyboard Test Film**.
2. Choose the scene containing your test shot.
3. Select **No takes** for a smaller bundle.
4. Choose **One timeline** for the simplest test.
5. Click **Export to Blender**.

Open the resulting bundle folder with **Show folder**.

Expected files include:

```text
film.json
storyboard.json
bundle.json
previz_build.py
shotlist.md
media/
```

Open `storyboard.json` and confirm:

- `schemaVersion` is 1;
- `sourceStoryRevision` and `storyboardRevision` are present;
- the selected image model is recorded;
- each beat has a stable `beatId`;
- each beat has `fromFrame` and `toFrame`;
- approved images have relative `media/...` paths and status/provenance;
- secondary-motion notes are present where supplied.

## 12. Open the storyboard reference in Blender

On IV Studio's Blender page, choose **Open it in Blender** to build the scene without rendering AI video.

Alternatively, use the Link add-on:

1. Open Blender's **3D Viewport → N → IV Studio**.
2. Select the exported bundle.
3. Click **Import from IV Studio**.

After the builder finishes, open the Scene selector and choose:

```text
IVS Storyboard Reference
```

Open the **Video Sequencer Editor**.

Expected result:

- one image strip per beat;
- strips are contiguous and match the beat durations;
- shot and beat markers exist;
- strip custom properties contain shot/beat IDs, revisions, prompts, and secondary motion;
- an `ANIMATOR_NOTES` text block says **REFERENCE ONLY, NOT FINAL FRAMES**.

For the automated fixture, the exact expected ranges are:

| Beat | Start | End, exclusive |
| --- | --- | --- |
| beat_01 | 1 | 37 |
| beat_02 | 37 | 97 |
| beat_03 | 97 | 145 |

Your manually split beats can have different ranges. Verify their durations against your own `storyboard.json` rather than expecting this fixture's exact ranges.

## 13. Verify render isolation

Switch back to the working previz scene, not **IVS Storyboard Reference**.

Render a short Workbench preview.

Expected result:

- the output contains the 3D scene/mannequins and intended 3D elements;
- storyboard cards do not appear in the output;
- your existing Blender scenes are not replaced;
- the working `.blend` path is not silently changed.

Do not render the storyboard reference scene as the final output.

## 14. Return previs to IV Studio

Using the add-on, click **Export to IV Studio** after rendering the working scene.

Expected result:

- completed clips appear in IV Studio's Blender page;
- each clip maps to its shot ID;
- repeating import does not create another run;
- a changed shot causes a review/conflict instead of silent replacement;
- guidance uses the actual 3D render, not the storyboard cards.

This step requires a working Blender render, but no AI video generation.

## 15. Test with Blender on another PC

Use the portable folder workflow:

1. Export the bundle on the IV Studio PC.
2. Copy the **entire bundle folder** to the Blender PC using USB or a shared drive.
3. Keep `storyboard.json`, `film.json`, `previz_build.py`, and `media/` together.
4. Import the folder through IV Studio Link on the second PC.
5. Verify the reference VSE and render the working scene.
6. Copy the completed bundle or its `out/` folder back.
7. Click **Check for new renders** on the IV Studio PC.

Do not depend on live folder watching across a network share. The explicit return scan is the reliable path.

The authenticated paired-worker and resumable live-transfer features are still future roadmap items, not part of this test.

## 16. Run the automated tests

From the repository root:

```bash
node test/story-operations.mjs
node test/storyboard.mjs
node test/blender.mjs
node test/guidance.mjs
node test/productions.mjs
node test/mcp-smoke.mjs
npm run build
npm run dist:blender
```

Expected results:

- Story operations: **4 checks pass**
- Storyboard and VSE fixture: **4 checks pass**
- Blender: **9 checks pass**
- Guidance: **3 checks pass**
- Productions: **39 checks pass**
- MCP smoke: server starts and storyboard tools are listed
- Application and add-on builds complete successfully

The storyboard test uses fake image jobs to verify service behavior without charging you or requiring a GPU. Its Python VSE fixture verifies exact strip ranges and metadata without opening Blender.

Run the complete regression suite:

```bash
npm run test:all
```

At the time of implementation, the result was **108 of 113 passing**, with these unrelated failures:

```text
tours
sizzle-cut
nodepacks
mac-update
cloudprep
```

The new `story-operations` and `storyboard` suites pass inside the full run. Do not treat those unrelated failures as evidence that this workflow failed.

## 17. Quick acceptance checklist

### Story and beats

- [ ] Scene and shot can be created and edited.
- [ ] Beat split, duplicate, reorder, and remove work.
- [ ] No overlap or out-of-shot timing appears.
- [ ] Discarding an AI proposal changes nothing.
- [ ] Accepting a proposal creates a new revision.

### Storyboard

- [ ] The selected image model is used and recorded.
- [ ] Every requested beat gets one draft image.
- [ ] Unchanged images are not regenerated.
- [ ] Editing one beat stales only that image.
- [ ] Stale images cannot be approved.

### Direct video

- [ ] The chosen image becomes the shot's first frame.
- [ ] Create opens the actual shot request.
- [ ] The request uses frames mode with the selected picture.

### Blender

- [ ] `storyboard.json` is in the bundle.
- [ ] **IVS Storyboard Reference** exists in Blender.
- [ ] VSE strips match the manifest's timing and IDs.
- [ ] The final 3D render contains no storyboard cards.
- [ ] Re-export does not overwrite the animator's working file.

## 18. Common problems

### “No ready image models”

Set up an image model in Create → Image or Settings → Setup. Model selection is required before generation.

### “This shot has no prompt yet”

Add an H3 prompt to the shot before using direct video.

### “This story changed from revision …”

Another edit was saved after your current view loaded. Review the latest film state and apply your change again; do not force a stale write.

### Image is marked stale

The beat or its source fields changed. Regenerate that beat before approving it.

### Storyboard file exists but images are missing in Blender

Check that images were generated and approved before export, and that the entire `media/` folder came with the bundle. Missing or stale images must not be replaced with unrelated frames.

### VSE reference scene is missing

Export a new bundle using the current version and rebuild it in Blender. Older bundles do not automatically gain the new reference scene.

### Storyboard cards appear in the render

You are rendering with reference strips enabled or rendering the reference scene. Switch to the working 3D scene and keep reference strips excluded.

### No second-PC connection appears

Use the portable folder workflow. Live paired-worker setup is not part of the current implementation.

### Headless test fails in this environment

The automated service and Python fixtures do not need a display. Real Electron and Blender rendering need a working display/graphics environment and installed applications.

## 19. What this test does not prove

- It does not prove a model will produce a beautiful or consistent image every time.
- It does not prove real Blender rendering if Blender is not installed and opened.
- It does not prove video generation if no video model is configured.
- Fake image and fake Blender tests prove contracts, timing, caching, and handoff logic—not visual quality.

For the final acceptance pass, use real storyboard images, one real direct-video request, a real Blender VSE scene, and a real 3D test render.
