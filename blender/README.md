# Techlit Studio for Blender

Two add-ons, pick your weight:

- **IV Studio Link** (`dist/iv-studio-link-<version>.py`, single file) — just **Import** and **Export**.
  Import builds a bundle (from the app's Blender page) into a new scene in your file; Export renders any
  missing shot clips and drops a flag in the bundle's `out/` — the running app notices and attaches the
  clips to their shots as guidance videos. No connection, no setup. Install: Edit → Preferences →
  Add-ons → Install from Disk → the `.py` file. Then 3D viewport → N → **IV Studio**.
- **Techlit Studio** (the full add-on, below) — the whole studio in Blender's sidebar.

## The full add-on

The whole studio inside Blender's sidebar: hunt shots, finish takes, make pictures, speak lines and
music, browse the Library, export a film to `.blend` scenes, and re-stage shots in 3D to send back as
hunts — driven over MCP by the same Techlit Studio service the app runs on, so projects, queue and
library are shared with the app.

> **Round trip without the add-on:** the app's own **Blender page** (sidebar → Blender) directly exports
> ready-to-open `.blend` scene files and their media, and can render the previz with headless Blender — no
> add-on needed. This add-on is the other direction: the studio *inside* Blender.

## Requirements

- Blender 4.1 or newer.
- Techlit Studio installed (or a dev checkout of this repository, built with `npm run build`). The
  add-on starts and drives Techlit Studio's own server; it never renders by itself.

## Install

1. Build the add-on zip from the repository root: `npm run dist:blender`
   (writes `dist/techlit-studio-blender-<version>.zip`), or use the zip from a release.
2. In Blender: **Edit → Preferences → Add-ons → Install from Disk…**, pick the zip, enable
   **Techlit Studio**.
3. Open the 3D Viewport sidebar (N) → **Techlit Studio** and press **Connect**. The add-on finds the
   installed app (or the dev checkout) by itself; the add-on preferences can point at a custom server
   command or data folder when it doesn't.

## The panels

- **Create · Shot** — the shot form: engine, mode, prompt (or a text block), character, references,
  frames. **Hunt** renders previews; the prompt checker runs first. **Use current frame** renders the
  viewport camera into the shot as first frame or reference.
- **Takes** — the job queue: watch hunts, **Finish take** (DLSS 5 or SeedVR2, RTX 2×, frame
  generation), cancel.
- **Create · Image** — pictures on the studio's image models, with references.
- **Audio** — speak a line in a character's voice, make music.
- **Film ⇄ Blender** — **Export film to Blender**: one `.blend` per scene with the VSE timeline of its
  shots, dialogue and animator-direction text strips, synchronized dialogue audio, a camera per shot, cast
  and place reference empties, storyboard sketches and every prompt as a text block. The app's Blender page
  also accepts a manually rendered video and can attach it directly to a chosen film shot. **Send shot / Send all shots**: render a previs from a shot camera (Workbench, grey) and
  hunt takes of it in the studio — H3 follows the clip's staging, camera and timing. And for a file that
  came from an IV Studio **bundle** (the app's Blender page, or `export_blender_bundle`): **Export to IV
  Studio** renders any missing shot clips with your scene's own settings and attaches them to their shots
  as guidance videos in one click — Film it then follows your camera move and blocking.
- **Storyboard references** — bundles can include `storyboard.json` and one approved image per beat. The builder creates a separate **IVS Storyboard Reference** VSE scene with exact beat frame ranges, shot/beat markers, prompts and secondary-motion notes. It is for scrubbing while animating and is never the scene you render.
- **Queue** — running and waiting jobs.
- **Library** — every render; import one as an image, a textured plane or a VSE strip.
- **All tools** — every MCP tool the server offers, with a form built from its schema.

## Development

The add-on is plain Python in `iv_studio/`, no dependencies beyond Blender's own `bpy`. It talks to
`out/main/mcp.js` over stdio (see `bridge.py`, `launch.py`, `mcp_client.py`). `npm run dist:blender`
rebuilds the zip; the app's side of the round trip lives in `src/service/blender.js` and
`resources/blender/previz_build.py`.
