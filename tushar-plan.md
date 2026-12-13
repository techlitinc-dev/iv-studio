# Tushar's Plan — Previz-driven Create, per-shot approvals, overnight batch

A plan (no code yet) for four connected features in Techlit Studio:

1. **Previz video from Blender as a Create input** — upload a previz video while creating a video; Hermes
   (the local prompt writer) rewrites the prompt from it; then generate.
2. **Saved Create settings per scene and per shot** — so every shot's setup can be re-run later in one
   overnight batch.
3. **Approve gate in Create** — nothing is generated until the parameters are approved; approval is what
   triggers the render.
4. **Muse Director workflow only after approval** — the Director workflow is built from the *approved*
   Create parameters, never from a draft.

Look-development images and audio are first-class inputs in all of the above.

---

## 1. What exists today (the foundation)

| Piece | Where | What it already does |
|---|---|---|
| Previz clips | `src/service/previs.js`, `staging.js` | Per-shot grey staging-board clips (`shot.guidance`), already flow into prompts as `<Video 1>` (`withRoom()` in `productions.js`) |
| Create page | `src/renderer/src/components/Create.jsx` | Full parameter form (mode, prompt, character, media refs, beats, speed…); renders immediately on "Film it"; knows its film context (`filmCtx`) |
| Canonical shot request | `productions.shotRequest(filmId, shotId, { allRefs: true })` | Builds exactly what Create would send (media, refs, LoRAs, lines) |
| Create memory | `src/service/createmem.js` | `last` + named `templates` per side — but **app-wide**, not per scene/shot |
| Prompt writer | Settings → Prompt writer (`writerOf`), Hermes = local engine (`hermesacp.js`) | Already rewrites/enhances prompts ("✦ Write it for me", `enhancePrompt`) |
| Muse Director workflows | `src/service/museworkflows.js` | `build()` → `fromCreateRequests()` already builds workflows from `shotRequest()`; `rebuildAll`, `saved()`, per scene/shot save |
| Overnight rendering | `OvernightQueue.jsx`, `src/service/renderqueue.js`, `muse:queue` | RunPod render queue for saved Director workflows |
| LookDev | `src/service/lookdev.js`, `LookDev.jsx` | Per-film beat images — can already be sent to Create |
| Marks | Create shot marks (`ready / approved / locked`, `pickMark` in `Create.jsx`) | A per-shot state concept already exists in the UI |

The gap is not capability — it is **sequencing and persistence**: previz upload + prompt rewrite is manual,
settings aren't saved per shot, renders start before anyone approves them, and Muse workflows can be built
from unapproved parameters.

---

## 2. Workstream A — Previz video upload + Hermes prompt rewrite in Create

**Goal.** In Create (video side), offer "Upload previz video". Once attached:

1. The previz clip becomes a video reference for the shot (same slot `shot.guidance` / `<Video 1>` uses).
2. A "Rewrite prompt from previz" action sends the current prompt + the previz clip to the prompt writer
   (Hermes when Settings → Prompt writer is local) and proposes a rewritten prompt — as a **diff the user
   approves**, exactly like the existing "Plan it" proposal flow in `Create.jsx` (planner.js pattern).
3. Only after the user accepts the rewritten prompt does it land in the form.

**Where it lands.**

- `productions.js` — extend `shotRequest`/`createRequest` so an uploaded previz file is carried in
  `request.media` as `{ kind: 'video', file, guidance: true }` (or reused via `shot.guidance` for film
  shots). `withRoom()` already writes the `<Video 1>` retention block when previz is present.
- `Create.jsx` — an upload control in the media/refs area; a "Rewrite prompt from previz" button next to
  the prompt field; proposal panel reusing the planner diff UI.
- New service helper (e.g. `previzRewrite` in `productions.js` or a small `previzprompt.js`) that builds
  the writer's brief: "Here is a previsualization clip of this shot (blocking + camera move) and the current
  prompt. Rewrite the prompt so the video follows the previz's camera path, speed, framing and actor
  positions; keep the story, cast and dialogue." It runs through the existing `writerOf(readSettings(BASE))`
  plumbing — no new engine.
- Blender side: `blender/` exports previz clips today for the staging board; accept any video file so a
  clip rendered in Blender and exported by hand works the same (`window.ivstudio.files.pick('video')`).

**Acceptance.** Upload previz → rewrite → accept → "Film it" produces takes that follow the previz camera
move; rejecting the proposal leaves the original prompt untouched.

---

## 3. Workstream B — Save Create settings per scene/shot + overnight batch

**Goal.** Every time a film shot is set up in Create, the full setup is saved **against the film's scene and
shot**. A "Generate all un-generated videos overnight" action then walks every approved shot setup and
renders it without further clicks.

**Where it lands.**

- Extend `createmem.js` (or a sibling `shotsetups.js`) with a per-film store:
  `create-setups.json` keyed by `filmId → shotId → { form, approved, approvedAt, version }`. Reuse
  `cleanForm()` as-is. Scene-level defaults: a scene entry that shots inherit until overridden
  (`sceneId → form` as the fallback layer).
- Save triggers: whenever Create renders for a film shot (`saveLast(..., { ran: true })` already hooks
  this), and on explicit "Save setup for this shot" / "Save as scene default".
- Overnight batch: a new queue path in `renderqueue.js` (or reuse it) that, per film, enumerates shots with
  `approved` setups that have no finished take, rebuilds each request via `shotRequest()`, and renders
  sequentially on RunPod (the existing `muse:generate`/queue preflight already wakes the pod). Local GPU
  rendering overnight can be a settings toggle. UI: an "Overnight" button on the Projects film page and in
  Story Builder, listing what will run and what will be skipped (already has takes, not approved, missing
  prompt).
- After each overnight take finishes, the shot shows up exactly as if the user had rendered it in Create
  (same project/takes — `createRequest` already renders into the shot's own project, so nothing needs
  sending back).

**Acceptance.** Approve setups for 5 shots → click Overnight → return in the morning: 5 takes queued/finished,
each tagged with its shot; skipped shots report why.

---

## 4. Workstream C — Approve gate in Create

**Goal.** On Create's video side, parameters are **draft until approved**. "Film it"/generate is disabled
(or re-labelled) until the user clicks **Approve setup**; the render starts only from the approved snapshot.

**Where it lands.**

- `Create.jsx` — an **Approve setup** action (primary button) that snapshots `form` (via `cleanForm`),
  stores it in the per-shot store (Workstream B) with `approved: true`, and only then arms the render
  button. If any parameter changes after approval, the approval is marked **stale** (chip/badge), renders
  pause again, and re-approval is one click.
- Compare by hash: store `runKey` (createmem already computes one) — changing the form invalidates it.
- Film shots: tie into the existing shot marks (`ready/approved/locked`); approving the Create setup sets
  the shot to `ready`. An approved-then-changed setup must not silently render the new draft.
- The gate is per render action, not a new mode: single "Film it" keeps working for non-film work, but for
  film shots the button reads "Approve to film" until approved. (Decision point D1 below.)

**Acceptance.** Change any field after approval → button reverts to "Approve to film" with a visible
"parameters changed" hint; nothing renders from an unapproved or stale setup.

---

## 5. Workstream D — Muse Director workflow only from approved Create data

**Goal.** The Director Muse workflow for a scene/shot is generated **from the approved Create setup only**.
If the setup isn't approved, no workflow is built; if it changes, the saved workflow is rebuilt on demand.

**Where it lands.**

- `museworkflows.js` — `fromCreateRequests()` already consumes `shotRequest()`; add a guard: build from the
  **approved snapshot** when one exists (`create-setups.json` from Workstream B) instead of live shot data,
  falling back to live data only when there is no approved setup and the user explicitly asks (with a note
  in `iv_muse.notes`).
- `Create.jsx` — the existing "Shot in ComfyUI / Scene in ComfyUI / Edit offline" links (`openMuse*`) get an
  "Approve first" state: disabled (with tooltip) until the setup is approved; after approval they build the
  workflow from the approved snapshot.
- Story Builder's `Rebuild Director` menu follows the same rule (approved-only), so an overnight Muse queue
  never picks up draft parameters.
- Approval stamps land in the workflow metadata (`iv_muse`): `approvedAt`, setup version, and a hash — so
  an outdated saved workflow can be detected and rebuilt.

**Acceptance.** With no approval: workflow buttons disabled. After approval: workflow contains exactly the
approved references (previz, LookDev images, audio, LoRAs, prompt). Change + re-approve → next workflow
build reflects the new setup; the old one is flagged stale.

---

## 6. Cross-cutting — LookDev images and audio

- **LookDev images**: `lookdev.js` beat images are files on disk; Create's media tray already accepts
  pictures. The plan only needs: (a) a "Send to Create" affordance from LookDev that attaches the beat
  image to the shot's setup (persisted in the setup snapshot), and (b) the overnight batch carrying them
  through `shotRequest()` (`storyBuilderRefs` already collects beat frames).
- **Audio**: voice lines (`sh.voiceLine.file`) already ride into Muse workflows as `refAudios`. For the
  previz flow, allow attaching a music/ambience track in Create; the setup snapshot keeps `{ kind: 'audio',
  file }` entries; `withRoom()`'s `overall_soundscape` / `non_diegetic_music` fields pick them up; the
  overnight batch passes them along unchanged.

---

## 7. Data model

One new per-film store (e.g. `data/productions/<filmId>/create-setups.json`):

```
{
  "scenes": { "<sceneId>": { "form": <cleanForm>, "savedAt": "…" } },          // scene defaults
  "shots":  { "<shotId>": {
      "form": <cleanForm>,            // prompt, mode, media (previz, LookDev pics, audio), LoRAs, speed, beats
      "approved": true,
      "approvedAt": "…",
      "runKey": "<hash of clean form>",
      "version": 3
  } }
}
```

- The app already renders into the shot's own project (`createRequest`), so approved setups replay
  deterministically.
- Deleting a shot cleans its entry; film export/import (`preproduction.js`) should carry the setups so an
  imported film can still run overnight.

---

## 8. Implementation order

1. **Setup store + save/load** (`create-setups` service, mirroring `createmem.js`) — no UI yet.
2. **Approve gate** in Create (snapshot, stale detection, button states).
3. **Previz upload + Hermes rewrite** in Create (writer brief, proposal diff UI, media slot).
4. **Overnight batch** (enumerate approved setups → render queue; Projects + Story Builder buttons).
5. **Muse-from-approved** guard in `museworkflows.js` + Create/StoryBuilder button gating.
6. **LookDev "Send to Create"** + audio attachment polish.
7. Tests at each step (service-level, no GPU): setup store round-trip, stale detection, previz media in
   `shotRequest`, approved-only workflow build, overnight enumeration. Add to `test/run-all.mjs` **and**
   `scripts/ci-linux.sh` (both lists).

## 9. Decisions to settle

- **D1 — Gate strictness.** Strict (film shots never render unapproved) vs. soft (warn but allow). The ask
  reads strict; recommend strict for film shots, untouched for ad-hoc Create.
- **D2 — Overnight target.** RunPod only (matches the Muse queue), or local GPU too? Recommend RunPod-first
  with a local toggle.
- **D3 — Stale workflow policy.** Auto-rebuild on next open, or ask? Recommend ask (rebuilds are explicit
  today via Rebuild Director).
- **D4 — Scene defaults inherit or copy?** Recommend copy-on-inherit with a visible "inherited from scene"
  tag, so later scene edits don't silently change shots.

---

## 10. Instructions for an AI agent (paste-ready)

```
You are working in the iv-studio repo (Electron + React + ComfyUI services). Read tushar-plan.md first and
treat it as the spec. Implement in the numbered order of section 8, one workstream at a time, verifying each
before moving on.

Hard requirements:
- Nothing renders a film shot from Create until its setup is approved (workstream C, strict mode D1).
- Director Muse workflows must build from the approved Create snapshot only (workstream D); unapproved or
  stale setups disable the workflow buttons with a tooltip saying why.
- Previz video upload in Create must route through the existing prompt writer (writerOf / Hermes) and show
  the rewritten prompt as an approve/reject diff — never overwrite the prompt silently.
- Approved setups persist per film/scene/shot in a create-setups store (mirror src/service/createmem.js
  patterns: JSON in the data dir, cleanForm reuse, size guard). Film shots render via productions
  .shotRequest()/createRequest() so takes land in the shot's own project.
- The overnight batch enumerates approved setups with no finished take, renders them through the existing
  render queue (RunPod-first), and reports skips with reasons. Add its UI on the Projects film page and in
  Story Builder.
- LookDev images and audio ride as ordinary media entries in the setup snapshot and survive replay.
- Follow existing code style (comment headers explaining why, service modules in src/service, IPC handlers
  in src/main/index.js with preload additions in src/preload/index.js, React pages in
  src/renderer/src/components).
- Tests: add service-level tests (no GPU) to test/ for each workstream and register them in BOTH
  test/run-all.mjs and scripts/ci-linux.sh. Run: the new tests, the touched suites (storyboard, beats,
  productions, preproduction, muse, muse-workflows, renderqueue, createmem), then npm run build and
  npm run test:all. Note: test/credits.mjs and test/muse.mjs fail on the pristine tree — pre-existing,
  do not try to fix them.
- Do not commit or push; leave the working tree clean of build output (check git status before finishing).

Definition of done: approve a setup in Create → change a field → render is blocked and marked stale →
re-approve → render proceeds; upload a previz → Hermes rewrite → accept → prompt updated; approve several
shots → overnight batch renders them all; with no approval, Muse workflow buttons are disabled; after
approval, the saved workflow matches the approved references.
```
