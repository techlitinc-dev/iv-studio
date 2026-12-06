# Tutorial — 3D Environments (HY-World 2.0)

> Turn a storyboard environment image into a real 3D world, then let the
> Blender agent stage your scenes and shots inside it. The environment stops
> being a prompt guess and becomes a reusable asset.

**The flow in one line:**
environment image → **greybox previz repaint** (MiniMax H3 Image edit) → RunPod + ComfyUI + HY-World 2.0 (WorldMirror) → splat → mesh GLB in `worlds/` → agent imports it into Blender → characters, cameras, animation as usual → render previz → H3.

**Every world renders in two steps, automatically.** WorldMirror reconstructs
simple matte geometry well and photographic detail badly (textures, signs and
clutter come back as melted noise), so step 1 repaints the detailed environment
image as a clean greybox previz frame — untextured clay render, mannequin
people, low-poly plants, same framing — and step 2 reconstructs the *previz*
into the 3D scene. The previz picture is kept in `worlds/` as
`iv_world_previz_<name>.png` so you can see exactly what the reconstruction saw.

**Setup is fully automatic.** The first world you generate installs everything
on your cloud — the node pack, its gsplat build and the WorldMirror 2.0 models —
with progress on the Cloud page. There is nothing to install by hand.

---

## 0 · What you need before starting

| Requirement | Where |
|---|---|
| RunPod configured (volume + pod) | Cloud page in the app — the only setup step |
| The `iv-studio` network volume with ~80 GB free | RunPod console (the app offers to grow it) |
| Blender connected | as usual for the Blender MCP agent |

Everything else — the HY-World 2.0 node pack, its CUDA build, the WorldMirror
2.0 weights (~5 GB, not gated, no Hugging Face token needed) — installs itself
on the pod the first time you generate a world.

**GPU:** an L40S / A6000-class 48 GB pod is recommended. A 24 GB card works
with `low_vram_mode` (see Troubleshooting).

---

## 1 · The first generate (one-time setup)

The first `generate()` call does all of this by itself:

1. **Starts (or restarts) your cloud GPU.** A pod booted by an older app version
   is replaced, so its boot installs this version's node packs.
2. **Installs the HY-World 2.0 node pack** on the pod (`AHEKOT/ComfyUI_HYWorld2`,
   commit-pinned in `models.json`): clone, Python requirements, then its
   `install.py`, which builds the vendored gsplat CUDA extension. One time per
   app version; the volume remembers it (boot stamp).
3. **Downloads the WorldMirror 2.0 weights** (~5 GB from
   `tencent/HY-World-2.0` on Hugging Face) into ComfyUI's models folder on your
   network volume, the first time a world renders. The files being there is the
   marker — every later pod and render skips it.
4. **Renders your world** in two steps — the picture is repainted as a greybox
   previz (MiniMax H3 Image's edit; its checkpoint and VAE download from the
   catalog the first time, ~22 GB once — its text encoder is H3 video's own,
   already on the volume), then the previz goes through WorldMirror — and
   downloads the mesh into the app's `worlds/` folder.

Budget **30–60 minutes** for this first call (mostly the one-time CUDA build);
progress shows on the Cloud page and in the app's log. Every later world is
just steps 1 (a few minutes if the pod was off) and 4 — roughly **4–6 minutes**
of GPU time each (the previz repaint plus the reconstruction).

Check where setup stands at any time:

```js
await window.ivstudio.worlds.status()
// { state: 'not-setup' | 'setting-up' | 'ready', ready, note? }
```

---

## 2 · Prepare your environment images

For each environment in your film (kitchen, street, office…):

1. Generate or pick the **storyboard environment frame** — the wide establishing
   view works best.
2. Nothing else: the **greybox style pass is automatic** (step 1 of every
   generate). If you already have a clay/greybox render of the location, pass
   `previz: false` to skip the repaint and reconstruct it directly.
3. Name images after the environment: `kitchen.png`, `street-night.png`.

**Tips**
- Interiors reconstruct better than vast exteriors.
- One image = one viewpoint; geometry behind the camera is hallucinated. Keep
  planned camera angles near the storyboard angle, or accept soft detail there.
- A **panorama** input reconstructs far more coverage than a flat frame — worth
  it for a hero location.

---

## 3 · Generate a 3D world

From the app's service API (`window.ivstudio.worlds`):

```js
// where setup stands (never starts the GPU)
await window.ivstudio.worlds.status()

// generate (blocking call; progress arrives via onProgress)
const off = window.ivstudio.worlds.onProgress(p => console.log(p))
const world = await window.ivstudio.worlds.generate({
  imagePath: '/path/to/kitchen.png',
  name: 'kitchen'
  // previz: false  // only if the picture is already a greybox/clay render
})
off()
// → { name: 'kitchen', file: '<data>/worlds/iv_world_mesh_kitchen_<id>_00001_.glb',
//     previzImage: '<data>/worlds/iv_world_previz_kitchen_<id>.png', status: 'success', … }
```

- The pod wakes on demand and idles off afterwards — no manual pod management.
- Repeat per environment. Batch tip: keep generating while the pod is warm —
  the first call pays the cold start, the rest are fast.

List what you have:

```js
await window.ivstudio.worlds.list()
// [{ name, file, sourceImage, status, createdAt, … }]
```

Records live in `<data>/worlds/worlds.json` next to the world files, so they
survive restarts.

**What the file is:** a real **GLB mesh** with vertex colors. WorldMirror reconstructs the scene as a
gaussian splat; ComfyUI's built-in `SplatToMesh` extracts a colored mesh surface from it (the splat PLY is
kept alongside as a debug copy). Mesh detail is set by `SplatToMesh`'s `resolution` in
`resources/cloud/worlds/world_from_image.json` — default **384**; lower (64–768 range) is faster and smaller,
higher is finer but costs time and VRAM (it grows with resolution³).

---

## 4 · Use a world in Blender (via the agent)

The Blender MCP agent has a tool:

```
import_world { file: "<data>/worlds/iv_world_mesh_kitchen_x1y2_00001_.glb", saveAs?: "scene.blend" }
→ { dimensions, floor_z, center, object_count, objects, blend? }
```

What it does inside Blender:
1. imports the world (`.ply` or `.glb`),
2. **grounds it deterministically** — lowest point snapped to Z=0, XY centered
   on the origin,
3. returns a report the agent uses to place things correctly.

When directing the agent, say which world to use, e.g.:

> "Import the kitchen world and stage the scene: Meera enters through the door,
> master shot from the corner, then coverage."

The agent imports the world first, reads the dimensions/center from the report,
then places characters and cameras on real geometry — instead of inventing a
room from scratch.

**Good habits**
- One world per Blender scene; save as its own `.blend` (`saveAs`).
- Check the agent's first camera against the original storyboard angle — the
  reconstruction is most accurate there.
- Characters/props/animation are unchanged from your normal workflow.

---

## 5 · From previz to final

1. Render the shot(s) from Blender as your **reference/previz video** — the
   world gives clean motion, composition and lighting cues.
2. Send through **MiniMax H3** as usual — it repaints with photoreal detail
   while keeping your motion.
3. Sound in Blender / your normal audio pipeline.
4. Because every shot in a sequence uses the *same world*, the location stays
   identical across all of them — that is the continuity win.

---

## 6 · Troubleshooting

| Symptom | Fix |
|---|---|
| `status()` says `not-setup` | Set up RunPod on the Cloud page and switch Render on to the cloud |
| First generate is slow | Expected: one-time pack install + gsplat build + model download. Later runs are minutes |
| Generate fails: unknown node class | The pod is older than this app version — it is replaced automatically on the next generate; if it persists, stop the cloud GPU on the Cloud page and retry |
| Generate fails during the pack build | The gsplat CUDA build failed on the pod — the boot log on the Cloud page has the compiler error; retry once (transient), else report it |
| Job finishes but no world file found | Check the pod's ComfyUI output folder for `iv_world_mesh_*_00001_.glb` (and `iv_world_*_gaussians.ply`); the save nodes' name patterns may have changed upstream |
| `IVSplatFromFile` errors on the splat PLY | The pack's PLY dialect changed — update the pack pin or report it; the PLY itself is still in the pod's output folder |
| OOM on the pod | Use a 48 GB GPU, or set `"low_vram_mode": true` (and lower `target_size`) in `resources/cloud/worlds/world_from_image.json`; lower `SplatToMesh`'s `resolution` too |
| World looks melted behind the camera | Expected — single-image reconstruction. Keep cameras near the storyboard angle |
| Character floats or is giant | The grounding report is your friend: check `dimensions` — regenerate the world if scale is nonsense |

---

## 7 · Cost sense

- One world ≈ 3–5 min GPU ≈ a few cents on an L40S; the first one adds the
  one-time setup (about an hour of pod time, once per app version).
- One world serves **every shot in that location** — generate once per
  environment, not per shot.
- Storage: mesh GLBs are typically 5–100 MB depending on `resolution`; the splat PLY debug copies are larger
  (50–500 MB) and can be pruned from the app's `worlds/` folder freely.
