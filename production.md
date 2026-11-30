# Production: a 3-hour film, run like a real production house

How IV Studio takes a feature-length film — up to 8 hours by the data model, sized here for a
3-hour (180-minute) movie — through every step the way a real production house runs it: locked
script, breakdown, schedule, shoot days, dailies, editorial stages, mix, delivery.

This document is the design contract for the feature-film workflow. It describes what exists
today (grounded in `src/service/`), what each production phase adds, the instructions for running
a film through it, and the userflow end to end.

---

## 1. The scenario

A client commissions a 3-hour film. In IV Studio that is:

- **1 Feature** (`src/service/feature.js`) — the long-form layer: treatment, acts, running order,
  budget, assembly.
- **~25–40 Sequences** — each sequence is an ordinary **Production** (`src/service/productions.js`,
  the short-film engine: idea → script → cast → storyboard → film → watch). A sequence is one
  reel; keeping films as many small productions is what keeps every existing tool fast and usable.
- **~1,550 shots** — `feature.js` plans at ~7 finished seconds per shot
  (`SHOT_SECONDS`): 180 min × 60 ÷ 7 ≈ 1,543.
- **1 master Edit** — the assembly cut that joins every sequence's rough cut in order (`feature.js`,
  `cut: editId`).
- **Cloud-first rendering** — at this scale the queue (`src/service/renderqueue.js`) runs on
  RunPod/Modal (`src/service/cloud.js`); `featureEstimate()` in `feature.js` turns the target
  minutes and a speed preset into shot count and cloud GPU minutes before anything is spent.

Rule of thumb carried through the whole document: **a sequence is never longer than a working
session.** If a reel can't be planned, shot and reviewed in a day or two of work, split it.

---

## 2. The pipeline and where it lives

| Phase | Real-world step | IV Studio surface | Status |
|---|---|---|---|
| Development | Treatment, acts | Feature brief + `actPlan()` (feature.js) | Exists |
| Development | Screenplay, revisions, lock | Productions script (screenplay.js) | **Add: revisions + locked flag** |
| Pre-production | Script breakdown (elements per scene) | New: Breakdown view | **Add** |
| Pre-production | Stripboard / one-line schedule | New: Stripboard (builds on FilmPlan) | **Add** |
| Pre-production | Schedule (day per shot) | `FilmPlan.jsx` Gantt + auto-plan | Exists — **extend: group by setup** |
| Pre-production | Day-out-of-days (cast/location usage) | New: DOOD report | **Add** |
| Pre-production | Budget (estimate vs actual) | MovieDashboard numbers | **Add: Budget page** |
| Pre-production | Casting, lookbook, storyboard, animatic, previz | Productions steps 3–4, Characters, LoRAs, `staging.js`/`previs.js` | Exists |
| Production | Shoot days, call sheets | Plan days → New: Shoot-day view + call sheet | **Add** |
| Production | Batch rendering | `renderqueue.js` (parallel, chain, previz/retake modes) | Exists — **extend: multi-pod** |
| Production | Dailies + circle takes | `dailies.js` (batch reels) | **Extend: per-day dailies + selects** |
| Production | Daily production report | New: report from ledger + queue | **Add** |
| Post | Assembly → rough → fine → picture lock | Feature `cut` + `edits.js` | **Add: cut stages + lock** |
| Post | Grade / consistency | Sequence join smoothing (renderqueue.js), `review.js` | **Extend: cross-sequence check** |
| Post | Sound: dialogue, ADR, foley, music, mix | Voices/Lines/Dub, `sounds.js`, `music.js`, loudness | **Add: per-sequence sound checklist** |
| Post | Titles & credits | Editor titles, end card | **Add: credits builder** |
| Delivery | Master, versions, archive | MP4 export, loudness presets | **Add: delivery presets + archive** |

---

## 3. Instructions by phase

### 3.1 Development — write and lock

1. **Create the Feature.** Features → New film. Name, logline, aspect, target minutes (180),
   video model and speed preset every sequence inherits. Paste or write the **treatment** — the
   story every sequence's script is written from.
2. **Acts.** `actPlan()` seeds the classic three acts sized to the target (25% / 50% / 25%).
   Rename, re-minute, or add acts freely (a 3-hour film may want 8 sequences per act).
3. **Sequences.** Add a sequence per reel under its act, each with a one-line logline. Each
   sequence opens the existing Projects wizard. Write or generate each sequence's script from the
   treatment (the planAll writer pass, one scene at a time).
4. **Lock the script (new).** When a sequence's script is approved, **Lock script** on the
   production. Locking:
   - snapshots the screenplay text as `lockedRevision`,
   - flags the sequence as ready for breakdown and scheduling,
   - any later edit creates a new revision and marks scenes whose shots are affected, so
     re-planning shows a diff instead of silently rewriting shot lists.

### 3.2 Pre-production — break it down, schedule it, budget it

5. **Breakdown (new).** On a locked sequence, **Break down** runs one writer pass per scene
   (`screenplay.js` already gives headings, elements and speakers) and tags each scene with its
   elements: who's in it (cast), props, wardrobe notes, VFX notes, INT/EXT, time of day. The
   result is a per-scene element list stored on the scene — the raw material for scheduling and
   DOOD.
6. **Storyboard as usual.** Run the storyboard step per sequence: coverage plans (Slate's twelve,
   `filmcraft.js`), sketches, animatic, staging board, previs. For a 3-hour film this is done
   **one sequence at a time**, never all at once.
7. **Stripboard (new).** The stripboard re-groups the sequence's scenes by **setup**
   (location × INT/EXT × time-of-day) — the order a real assistant director would schedule in.
   Drag strips to re-order setups; shots inherit their scene's setup.
8. **Schedule.** Open **Plan** (`FilmPlan.jsx`). Auto-plan now schedules by stripboard order
   (group every shot at the same setup consecutively — fewer company moves) at N shots per day;
   drag any bar to override; scene rows summarize their shots' spans as today.
9. **Day-out-of-days (new).** The DOOD report flips the plan: pick a character or location, see
   every day it is needed across the whole feature. Use it to spot "this actor works 30 of 40
   days" and to order sequences so expensive elements finish early.
10. **Budget (new).** The Budget page (built into `MovieDashboard.jsx`) shows, per feature and
    per sequence: **estimate** from `featureEstimate()` (shots × preset times, character
    training, GPT-image panels from `images.gptSpend`, songs) against **actual** from the
    cloudspend ledger (`cloudspend.json`), the queue's billed GPU seconds and the daily cloud
    budget cap (`cloudspend.js`). Add a contingency line (industry default 10%) and the daily
    spend cap stays the hard stop.
11. **Call sheets (new).** For each planned shoot day, **Call sheet** generates: the day's shots
    in order, cast and locations needed (from the breakdown), and continuity notes — wardrobe,
    light, weather, screen sides — pulled from the scene data and the last finished shot at that
    setup. Export as Markdown/PDF for the "crew" (or your own desk).

### 3.3 Production — shoot days, queue, dailies

12. **Shoot-day view (new).** The Dashboard gains a **Today** strip: everything scheduled for
    today per the plan, its state (written / filmed / finished / failed), one **Film today**
    button that hands the list to the render queue.
13. **Queue it.** `renderqueue.js` runs the list: previews first (previz mode for blocking,
    then real hunts, 2–3 takes), `parallel` takes on a 48–80 GB pod, `chain` carries shots on
    from the previous take's end. Multi-pod autoscaling (new) splits a shoot day's list across N
    RunPod pods when a single GPU would miss the day.
14. **Dailies (extended).** End of day, **Make dailies** cuts the day's takes into one reel —
    best take of each shot first, each after its card (seed, checks from `ranking.js`) — with
    `notes.md` (`dailies.js`, today batch-only; extended to any plan day). **Circle takes**
    (new): while watching, mark takes as circled/selects; circled takes surface first on the
    board's pick step and in Compare.
15. **Pick.** On the board (`FilmBoard.jsx`): filter to today's shots, watch takes, pick, finish
    at the preset's final size. The Film Dashboard's stacked bar (FilmDash.jsx) is the
    stand-up: finished / to pick / filming / to film / failed per sequence.
16. **Daily production report (new).** One click: shots planned vs finished, failure reasons in
    plain words (`failures.js`), GPU minutes and dollars spent today, what's carried to
    tomorrow. Append-only log per shoot day.
17. **Reshoots.** Anything that fails review gets a **retake with a reason code** (continuity,
    likeness, line mis-heard, cut-away) — reason codes feed the report and the writer's next
    attempt (`review.js` already names the problem and one fix).

### 3.4 Post-production — cut, lock, mix, credits

18. **Sequence cut.** Each sequence's **Watch** step saves its rough cut and **Fine-tune in the
    editor** opens it. Editorial stages (new): tag each cut **Assembly → Rough → Fine →
    Picture lock**. A locked sequence cut freezes its timeline against agent edits (the editor
    already refuses locked tracks for agents — extend the same rule to a locked stage) and is
    what the master cut may pull.
19. **Master cut.** The feature's `cut` Edit assembles every locked sequence cut in order
    (`applyOps` in `feature.js`). Re-assemble after any sequence re-locks; earlier trims on the
    master are preserved where clips survived.
20. **Grade & consistency (extended).** Run the cross-sequence consistency check (new): sample
    frames across joins, compare look/character drift against the bible (`bible.js`), list
    mismatches with a fix (re-finish with SeedVR2, replace the shot, join smoothing already in
    `renderqueue.js`).
21. **Sound checklist (new).** Per sequence, a tracked pass: dialogue (every spoken line present
    and intelligible), ADR where Whisper mis-heard (Dub effect), foley/ambience from
    `sounds.js`, music from the feature's `songs`, mix at the delivery loudness. Nothing exports
    with an open sound item.
22. **Credits (new).** **Credits builder** turns the feature's cast, characters, voices and
    sequences into title clips in the editor's style; the existing end card stays optional.

### 3.5 Delivery

23. **Delivery presets (new).** Master export at the feature's spec — resolution, fps, loudness
    (Online / TV, already in the editor) — plus named versions (trailer via the Sizzle
    `trailerId`, teaser verticals, review screener with watermark).
24. **Archive.** **Archive film** bundles the feature JSON, sequence scripts/shot lists, budget
    ledger and exports into one folder for the client hand-off and for cold storage.

---

## 4. Userflow (end to end)

```
Dashboard
  └─ Features → New film ──► Feature page (brief, acts)
       │
       ├─ per act ──► + Sequence ──► Projects wizard
       │     Idea → Story (from treatment) → [Lock script]
       │     → Cast & places → Storyboard (animatic, coverage)
       │
       ├─ Breakdown ──► per-scene elements (cast/props/wardrobe/VFX)
       ├─ Stripboard ──► setups ordered
       ├─ Plan (Gantt) ──► auto-plan N/day, drag to override
       ├─ DOOD ──► cast/location day usage ──► reorder sequences
       └─ Budget ──► estimate vs actual, contingency, daily cap

Shoot loop (per shoot day)
  Today strip ──► Film today ──► Render queue (parallel/chain, cloud)
       │
       ├─ Make dailies ──► reel + notes ──► circle takes
       ├─ Board: filter today ──► pick takes ──► finish
       ├─ Review failures ──► retake with reason code
       └─ Daily production report ──► carry-over list

Post loop (per sequence, then master)
  Watch ──► editor ──► Assembly → Rough → Fine → Picture lock
       │
       ├─ Master cut assembles locked sequences
       ├─ Consistency check (grade/character across joins)
       ├─ Sound checklist (dialogue/ADR/foley/music/mix)
       └─ Credits builder

Delivery
  Delivery presets ──► master + versions ──► Archive film ──► client
```

The standing rule: **the Feature page is the only place the whole film is visible at once**
(`MovieDashboard.jsx`); everywhere else you work one sequence — one reel — at a time.

---

## 5. Data and scale notes

- A feature is one JSON in `features/<id>.json` (`feature.js`); a sequence is one production
  JSON. 40 sequences ≈ 40 small files plus one feature file — the per-file JSON store
  (`datafolder.js`) is fine at this scale; no new storage layer.
- The board (`FilmBoard.jsx`) is already built for a 1,000-shot film (fold scenes, filter,
  bulk film); 1,550 shots across 40 sequences stays under that per-sequence.
- Every shot remains an ordinary Studio shot (`shot.projectId`), so Shots, Library, Compare,
  Review and the chat's tools keep working untouched.
- Cost control already exists in layers: per-step confirmation, chat daily limit
  (`spending.js`), cloud daily cap (`cloudspend.js`). The Budget page adds the forward-looking
  half — estimate before spend.
- Multi-pod (one queue, N RunPod pods) is the only change that touches money-per-minute
  infrastructure; land it after the shoot-day loop is proven on a single 48–80 GB pod.

## 6. Custom ComfyUI workflows and the RunPod cloud

**What works today.** My workflows (`src/service/customflows.js`) already runs any ComfyUI
workflow saved in API format (ComfyUI: Dev mode on → "Save (API format)") from IV Studio, on
this PC **or your own RunPod/Modal**: the app reads the graph once, builds a form from every
input worth controlling (prompts, numbers, seeds, toggles, media pickers, model names), checks
what the graph *needs* (node classes and model files), stages picked media into ComfyUI's
input, and queues it like any job — outputs from Save nodes land in the Library.

Models follow the workflow automatically. At submit, `cloudprep.js` reads the model files the
graph names: catalog models the volume lacks are downloaded there (only after you agree to the
size — and to growing the volume when it won't fit, at $0.07/GB/mo), and your own LoRAs/RefMods
are uploaded once, checked by SHA-256, and remembered in a per-PC ledger.

**The boundary.** A RunPod pod is built from a **pinned set of node packs** (`resources/models.json`,
installed on the volume by `runpod_boot.py` at setup). A custom workflow whose nodes come from
a pack outside that pinned list fails the needs check against the cloud's node snapshot — the
pod's ComfyUI simply doesn't have the class. So on RunPod today: workflows inside the pinned
set (H3, the image families, SeedVR2, RIFE, the audio nodes and IV Studio's own packs) just
run; arbitrary third-party packs need the pack added to the pinned list — a `models.json`
entry plus a boot-install step — which is the "any workflow in the cloud" upgrade.

## 7. Moving to another computer, or another RunPod key

**Pods are disposable; the volume is the identity.** Every wake creates a fresh pod named
`iv-studio-<timestamp>` (`runpod.js`), and the pod's gate deletes it after its idle minutes.
A pod is never reused — don't look for "the same pod" on another machine. What persists is the
**network volume named `iv-studio`** (100 GB default, `VOLUME_NAME` in `runpod.js`), and it
belongs to the RunPod **account**, not to any PC.

- **Same RunPod account, new computer.** The API key is stored encrypted, machine-bound
  (Electron safeStorage; a keyring on Linux) — copying the data folder or repo does *not*
  carry it, so you re-enter it on the Cloud page. Setup then calls `ensureVolume()`: it lists
  the account's volumes, finds the existing `iv-studio` volume and reuses it — models, node
  packs and renders intact. You get a new pod, not a new stack, and no model re-download (the
  pod only refreshes this version's app files). Your settings (GPU choice, idle shut-off,
  daily spend cap) live in the data folder and do travel across if you copy it.
- **A different RunPod account (another API key).** Volumes are per-account: the new account
  cannot see the old one, so `ensureVolume()` creates a **second, independent `iv-studio`
  volume** and the first pod downloads ~60 GB of models again. This is a parallel stack —
  same names, different account — billed separately (~$7/month per 100 GB each, plus GPU time),
  not "the same pod moved". Retire the old volume on RunPod's Storage page when the old
  machine or account is done, or both keep billing.
- **One account, two PCs at once: don't.** Both machines address the same volume, and both
  treat every `iv-studio-*` pod on the account as their own — setup and **Shut down GPU**
  stop those pods account-wide, so one machine kills the other's render pod. One RunPod
  account, one driving PC at a time.
- **Nothing re-copies.** Each PC keeps its own cloud ledger (`data/cloud/ledger-runpod.json`)
  of what's on the volume; when a fresh PC isn't sure, `prepareNow()` asks the running pod to
  list the volume's real files, so a cloned machine doesn't re-upload or re-download what is
  already there.

## 8. Build order

1. **Breakdown + stripboard + DOOD** — pure additions over `screenplay.js` scene data and the
   existing `plan` fields; no core flow changes.
2. **Budget page + call sheets + daily production report** — aggregation over `cloudspend.js`,
   `images.gptSpend`, the queue ledger and the plan.
3. **Script locking + shoot-day view + per-day dailies with circle takes.**
4. **Editorial stages + sound checklist + credits builder + consistency check.**
5. **Delivery presets + archive + multi-pod scaling.**
