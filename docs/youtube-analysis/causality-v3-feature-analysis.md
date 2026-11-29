# Causality Story Sequencer 3.0 — Feature & UI Analysis

> Reverse-engineered feature/UI specification of **Causality Story Sequencer v3.0**,
> built for reference while developing similar features in IV Studio.
>
> **Source:** [Causality Story Sequencer Version 3.0 Preview](https://www.youtube.com/watch?v=0aL-VKz8fOQ)
> by Hollywood Camera Work — 6:03, published 2022-03-18.
> **Method:** auto-captions read in full + 51 frames extracted from the video and inspected.
> **Video chapters:** Intro (0:00) · New Features (0:28) · Tags (1:22) · Filtering (2:22) · Timeline (3:19)

---

## 1. What the product is

Causality is a **story sequencer / nonlinear screenwriting tool**. A story is a deck of
**beats** — small story units ("Terminator gets clothes in diner (3)") that each carry a
title, synopsis, characters, tags, and screenplay text. The same beats are rendered in
three synchronized views:

1. **Script** — the final screenplay, beats as expandable sections between scene headings.
2. **Whiteboard** — a freeform canvas where beats are colored cards arranged in lanes/groups.
3. **Timeline** — beats as colored blocks on a ruler with per-character tracks and an
   emotion/readability curve.

Version 3.0's headline change: **the "beats vs. snippets" split is gone — everything is a
beat**, in both the script and the whiteboard, so every feature (tags, versions, synopsis,
editors) works identically everywhere.

---

## 2. Workspace layout

![Main workspace](screenshots/01-main-workspace.jpg)
*Full workspace (video 0:08). Demonstrated on a Terminator 2 project.*

| Region | Contents |
|---|---|
| Top menu bar | File · Edit · Script · Timeline · Characters · Whiteboard · Account · Window · Help · Developer |
| Left icon toolbar | **Display**, **Styling**, **Filter**, **Presets**, **Full Screen**, **Options** (gear) |
| Left panel — Script | Screenplay text; beats as expandable colored sections with characters/tags/synopsis rows |
| Center-top — Timeline | Beat blocks on a ruler, page + estimated runtime readout, scene labels, character tracks, readability curve; **Timeline / Research** tabs |
| Center — Whiteboard | Freeform canvas, lanes ("Main Lane", "Side-Plots") with grouped beat cards |
| Right panel — Inspector | Contextual editor for the selected beat **or** tag: Beat Name, Synopsis, Characters, Tags, Attachments |
| Bottom bar (whiteboard) | Pan/zoom tools, playback-ish arrows, and creation buttons: **Lane · Block · Group · Beat** |

The three views stay in lock step: select a beat anywhere and it highlights everywhere,
with a white indicator on the timeline and the inspector showing its data.

---

## 3. Beats — the atom of everything

### 3.1 Anatomy of a beat in the script

![Beat in script](screenshots/02-beat-in-script.jpg)
*A beat inside the screenplay (video 0:56).*

A beat block in the script contains, top to bottom:

1. **Header** — collapse arrow + beat title; the whole header is tinted with the beat's
   tag color (first tag wins — see §4.3).
2. **Characters row** — colored-dot chips (e.g. `Todd`, `Janelle`), added by typing in the
   script or via right-click.
3. **Tags row** — colored pill chips prefixed with an `✗` mark (e.g. `✗ John is rebellious`).
4. **Synopsis field** — small plain-text line; placeholder "(Synopsis)".
5. **Screenplay text** — the actual scene content in proper screenplay formatting.

### 3.2 Context menu (right-click a beat)

![Context menu](screenshots/05-beat-context-menu.jpg)
*(video 1:28)*

Items: **Insert Beat · Insert Break · Characters ▸ · Tags ▸ · Visibility ▸ ·
Beat Editor / Versions… · Show In Research · Delete · Merge Beats**.

### 3.3 Display menu

![Display menu](screenshots/03-display-menu.jpg)
*(video 0:48)*

- **Beat Display:** Expand All · Collapse All · Content Only · Final Script
- **Beat Details:** ☑ Show Characters · ☑ Show Tags · ☐ Show Block/Group Beginnings ·
  ☑ Show Synopsis Field
- **Display Margins:** Full · Compact ☑ · Squeezed · Super Squeezed
- **Zoom slider** (100% shown)

---

## 4. Tags as first-class objects

Tags are **objects you create and research**, not just labels (they replace the old
"subtext beats"). Each tag has a name and a color.

### 4.1 Research view

![Research folders and tag chips](screenshots/06-research-tag-chips.jpg)
*(video 1:44)*

The timeline panel switches to **Research** (tabs top-right of the panel). Left column:
**Research Folders** — `Research`, `New Ideas`, `Unsorted (173)`, `Boneyard`, `Tags`,
`Themes`, and a **Main Characters** folder listing all characters as color chips.
Center: **Contents** — the folder's items as colored chips. A **✓ badge** on a chip means
"this idea is currently used in the story" (transcript: *"the check mark indicates that
you're currently using this idea in the story"*). A **Relationships** view sits beside
Contents ("Drag folders here to arrange them visually").

### 4.2 Tag inspector

![Tag inspector](screenshots/08-tag-inspector.jpg)
*(video 2:08)*

Selecting a tag chip opens its inspector on the right: **Tag Name** + **Color swatch**.

### 4.3 Assigning tags to beats

- Right-click a beat → **Tags ▸** to add, or
- **Drag a tag chip from Research Contents onto beats** on the whiteboard/script.

![Dragging a tag onto beats](screenshots/07-drag-tag-onto-beats.jpg)
*(video 1:52)*

**Coloring rule:** if you color by tags, the **first tag determines the color of the
beat** (both the script header tint and the whiteboard card color).

### 4.4 Story threads

The workflow thesis: understand the story as **individual story threads** — one per tag
/ character trait / through-line. You create a tag per idea ("Terminator thinks like a
machine"), drop it on every beat where that vibe is expressed, then read each thread
in isolation (see §5).

---

## 5. Filtering

Right-click a tag (or beat) → filter. Effect, visible in both script and whiteboard:

- **Script** collapses to only the beats carrying that tag; everything else disappears.
- **Whiteboard** dims all non-matching beats to grey ghosts; matching beats stay colored.
- A **Reset Filter** button appears in the top toolbar (next to Display/Styling/Filter).

![Filtered script](screenshots/09-filtered-script.jpg)
*(video 2:24 — filtered on "Terminator thinks like a machine"; script shows only matching beats)*

Use case from the video: read a thread end-to-end and spot structural gaps —
*"you can see there's a gap of 15 pages and then it continues."*

---

## 6. Flow lines

The flagship visualization. **Click a beat and the app draws a line through every beat
that shares its tag(s)** — across lanes, visible when zoomed out, and combinable with
filtering (filter on the tag and follow the thread).

- The line is drawn in the **tag's color** and **labeled with the tag name** mid-line.
- It curves around the whiteboard connecting the matching beat cards in story order.

![Flow line — "John is rebellious"](screenshots/10-flow-lines-john.jpg)
*(video 3:19 — red line through 4 beats across "Introducing John" → "John Hacks ATM" → "T-1000 Checks Out Foster Parents")*

![Flow line — "The Dark Future"](screenshots/11-flow-lines-dark-future.jpg)
*(video 5:44 — blue line sweeping from "Showing The Future" into "Sarah In Psych Ward")*

This gives, per the narrator, *"a fantastic overview of each aspect of your story —
where a concept or character trait or through-line comes back into the story."*

---

## 7. Timeline

The timeline is the **overview** companion to the whiteboard:

- **Beat blocks** colored by tag, laid out proportionally on a page/ruler axis
  (numbers 0…110+).
- **Readout** top-left: beat number + estimated screen time, e.g. `14 | 00:06:23`.
- **Scene labels** under the ruler (scene names + INT/EXT locations, e.g.
  "Pescadero State Hospital", "Bank Parking Lot").
- **White indicator** marks the current beat; scrubbing moves it and the whiteboard in
  lock step ("they're always in lock step").
- **Hover a beat block → tooltip with its full title**; at sufficient zoom the title
  renders directly on the block.
- **Character tracks**: expandable per-character rows (John, Miles Dyson, Officer X,
  Sarah, T-1000, Terminator) with dots/blocks marking each beat the character appears in.
- **Curves**: an emotion/readability curve under the ruler (teal); tooltip callouts on
  peaks ("Sequence of rapid battle cuts"). Transcript notes emotion curves are
  "coming soon" and will live here.
- Side rail panels: **Scenes**, **Beats** (Main/Secondary/Small-Roles filter chips),
  **Characters**, **Curves (Readability)**.

![Timeline with character tracks](screenshots/12-timeline-character-tracks.jpg)
*(video 3:36 — character rows with presence dots; beat title tooltip over the playhead)*

![Timeline overview with readability curve](screenshots/13-timeline-overview.jpg)
*(video 4:00 — teal readability curve with beat-title callout)*

---

## 8. Whiteboard

- **Lanes** (horizontal bands, e.g. "Main Lane", "Side-Plots") created from the bottom
  bar's **Lane** button; within them, **Groups** and **Blocks** are nested containers.
- **Beat cards** are color-coded rounded rectangles showing the beat title (+ text
  summary at higher zoom); freeform placement inside groups.
- Cards are selectable, drag-assignable (tags), double-click opens the editor (§10).
- **Full-screen whiteboard mode** exists (Full Screen toggle in the left toolbar) — the
  narrator mentions doing *"all your work in the full screen whiteboard."*

![Whiteboard structure](screenshots/16-whiteboard-structure.jpg)
*(video 5:04 — zoomed out: Side-Plots / Main Lane lanes with nested groups and colored beat cards)*

The whiteboard is now effectively **a detailed second timeline**: scrub it and the
classic timeline + script follow.

---

## 9. Synopsis field & the "shadow script"

Every beat has a dedicated **Synopsis** field for goals — what the beat must achieve —
so you no longer write planning notes inside the screenplay itself.

![Synopsis field](screenshots/14-synopsis-field.jpg)
*(video 4:24 — highlighted synopsis above the script text)*

Second use: a **shadow script** — write what characters are *really* thinking, to
engineer subtext:

![Shadow script](screenshots/15-shadow-script.jpg)
*(video 4:48 — synopsis: "Sarah hates Silberman with a visceral passion"; screenplay line: "Hi, how are you? Have you lost weight?")*

Tags **replace subtext beats** from v2 — same workflow, but tags are reusable objects
instead of pseudo-beats.

---

## 10. Beat editors

Beats can be opened in a dedicated **Edit Beat** dialog *without* navigating to them in
the script — and a beat doesn't have to be in the script at all; park ideas on the
whiteboard and place them later. Multiple beat editors can be open at once.

![Edit Beat dialog](screenshots/17-edit-beat-dialog.jpg)
*(video 5:12)*

Dialog fields:

| Field | Notes |
|---|---|
| Beat Name | text |
| Synopsis | text |
| Visibility | dropdown (`Visible In Script`) |
| Beat is used | checkbox (green ✓) — marks the beat as part of the story |
| Characters | chips with ➕ |
| Tags | chips with ➕ |
| Script ▸ Version | dropdown (`Untitled Version (current)`) + **Action** menu |
| Script ▸ Location | `EXT ▾ | PARKING LOT ▾ | NIGHT ▾` (INT/EXT · scene · time-of-day) |
| Script ▸ text | screenplay editor |
| Duration (Seconds) | ☑ Auto / manual value |

---

## 11. Beat versions

Alternate versions of a beat's content:

- **Action menu → Clone**, name the clone ("Other version").
- Switch active version from the **Version dropdown**; `(current)` marks the active one.

![Cloning a version](screenshots/18-beat-versions-clone.jpg)
*(video 5:36 — Clone Name: "Other version")*

![Switched version](screenshots/19-beat-versions-switch.jpg)
*(video 5:46 — "Other version (current)" active; text now reads "on the bicycle" instead of "on the Harley")*

---

## 12. Implied data model

What a reimplementation needs at minimum:

```
Beat            { id, title, synopsis, scriptText, location(INT/EXT, scene, tod),
                  durationSec (auto|manual), visibility, isUsed, order, groupId? }
BeatVersion     { id, beatId, name, scriptText, isCurrent }
Tag             { id, name, color, folderId? }          // first tag colors the beat
Character       { id, name, color, tier (main/secondary/small) }
Folder          { id, name, kind (research|tags|themes|characters|boneyard|unsorted) }
Lane            { id, name, order }
Group/Block     { id, laneId?, parentId?, name, rect }
beat_tags       (beatId, tagId, position)                // ordered; [0] = color source
beat_characters (beatId, characterId)
```

Derived behaviors to implement:

- **Selection sync** across script / whiteboard / timeline (+ white "current beat"
  indicator on timeline).
- **Filter state** = set of tags; non-matching beats render dimmed (whiteboard) or
  hidden (script); toolbar shows Reset Filter.
- **Flow lines** = for each active tag, an ordered path through its beats, drawn as a
  labeled, colored curve over the whiteboard; toggled by beat selection.
- **Timeline** = proportional blocks from beat order/durations; scene bands; character
  presence tracks; readable-time readout; hover tooltips; scrubbing drives selection.
- **Research** = folder tree + chip grid with "in use ✓" badges; drag chips onto beats.
- **Inspector** = single contextual panel switching between beat / tag editing.

---

## 13. Feature checklist (build order suggestion)

| # | Feature | Depends on | Effort |
|---|---------|-----------|--------|
| 1 | Beat model + script rendering w/ expand/collapse | — | M |
| 2 | Inspector (beat fields) | 1 | S |
| 3 | Characters (chips, colors, tiers) | 1 | S |
| 4 | Tags as objects (name+color, tag inspector) | 1 | S |
| 5 | Whiteboard lanes/groups/cards | 1 | M |
| 6 | Selection sync across 3 views | 1, 5 | M |
| 7 | Display menu toggles (show chars/tags/synopsis, margins, zoom) | 1 | S |
| 8 | Synopsis field + shadow-script workflow | 1 | XS |
| 9 | Right-click menu (insert/delete/merge/visibility/beat editor) | 1 | S |
| 10 | Tag assignment (menu + drag from Research) | 4, 5 | S |
| 11 | Filtering (script + whiteboard dim, Reset Filter) | 4, 5 | M |
| 12 | Flow lines (curved labeled paths, filter interplay) | 11 | L |
| 13 | Timeline (blocks, scenes, scrubbing, lock step) | 5 | L |
| 14 | Character tracks on timeline | 13, 3 | M |
| 15 | Research view (folders, chips, ✓ badges, Relationships) | 4 | M |
| 16 | Beat editor dialog (visibility, location, duration) | 2 | M |
| 17 | Beat versions (clone/switch) | 16 | M |
| 18 | Readability/emotion curve | 13 | L |

---

## Appendix — cleaned transcript (auto-captions, deduplicated)

```
[00:11] Okay, this video is a quick overview of the features of Causality Story
        Sequencer version three, and this is a huge release with both a ton of new
        toys to play with and major internal restructuring for collaboration…
[00:32] …giving up on the distinction between beats and snippets. Now everything is
        just beats, whether you're in the script or the whiteboard. That leads to
        many new features. For example, small thing: we can now edit characters and
        tags directly in the script. If you enable Show Characters or Show Tags in
        the Display menu, characters add themselves as you type in the script — or
        you can right-click to add them.
[01:01] In the same way, everything about a beat is available in the inspector. When
        you're editing in Final Script mode you just have access to everything,
        everywhere. Tags are now much more first-class citizens in Causality… add
        them to beats the same way by right-clicking, and if you're coloring by
        tags, the first tag determines the color of the beat.
[01:46] Tags are also replacing subtext beats… tags are now actual objects that you
        create and research, and then you can simply drag them onto beats. So if you
        have an idea for a character trait — like that the Terminator thinks like a
        machine — you simply drop this tag on every beat where this vibe is being
        expressed. The check mark indicates that you're currently using this idea in
        the story. The point is then to understand the story as all these individual
        story threads.
[02:29] You can first of all filter on a tag by right-clicking, and now you can just
        read this story thread — that there's a gap of 15 pages and then it
        continues… It's much more front and center, which changes how you work.
[02:52] Another tag feature that will fundamentally change how you work is flow
        lines. Anytime you click on a beat, we draw lines through all the beats that
        use that tag or tags, and this gives you a fantastic overview of each aspect
        of your story. Especially when you zoom out, you can see where a concept or
        character trait or through-line comes back into the story. And of course it
        works with filtering…
[03:42] …the whiteboard is a real timeline now, basically a detailed view of the
        existing timeline, so we can scrub around… the white indicator shows the
        current beat. The existing timeline is then more of an overview and the
        place where you see emotion curves, which are coming soon, and they're
        always in lock step.
[04:24] Next is the synopsis. Every beat now has a dedicated synopsis field for
        writing goals for what the beat is supposed to achieve — you previously had
        to do this inside the script itself. Another use for the synopsis field is
        to write a shadow script, basically what the characters are really thinking.
        Writing a shadow script is a fantastic technique for creating subtext.
[05:13] Another benefit of beats as a clean concept is that we can now just open
        beat editors without having to go there in the script. The beat actually
        doesn't even have to be in the script… You can even open multiple beat
        editors and just do all your work in the full screen whiteboard. And there's
        a huge feature in here: we now have beat versions. You can write alternate
        versions of a beat and switch between them…
```

*All screenshots in this document are frames captured from the source video for
internal development reference.*
