# 3D worlds (HY-World 2.0 / WorldMirror)

`world_from_image.json` is the ComfyUI API workflow the Worlds service (`src/service/worlds.js`) queues on the
person's own cloud — step 2 of two. Step 1 repaints the location's detailed picture as a clean greybox previz
frame (MiniMax H3 Image's edit, built by `previzGraph` in `worlds.js` with `PREVIZ_PROMPT`, at its 4 MP floor and
the input's shape; the checkpoint and VAE are models.json catalog entries, downloaded the first time the step
names them, and the Qwen3-VL 32B text encoder is H3 video's own, already on the volume wherever H3 renders).
WorldMirror reconstructs simple matte geometry well and photographic detail badly, so it always receives the
previz picture, never the raw one (`generate({ previz: false })` skips the repaint for a picture that is already
a clay render). The previz is kept as `iv_world_previz_<name>.png` in the data folder's `worlds/`. Setup is
fully automatic — the first `generate()` does it all, riding the cloud's existing machinery:

- **Node pack** — `AHEKOT/ComfyUI_HYWorld2` (WorldMirror V2 nodes, commit-pinned) is a `node_packs` entry in
  `resources/models.json`, marked `"cloudOnly": true` (a PC never installs it). The pod's boot
  (`runpod_boot.py` → `ivcloud.pack_commands`) clones it, installs its requirements (torch family filtered out)
  and runs its `install.py` (the `"post"` step), which builds the vendored gsplat fork. The boot stamp covers
  the pack list, so an existing volume reinstalls once on the next pod start, and `freshPod` in `src/main`
  replaces a pod that was booted by an older app version.
- **Weights** — WorldMirror 2.0 (~5 GB, [`tencent/HY-World-2.0`](https://huggingface.co/tencent/HY-World-2.0),
  **not gated**, no Hugging Face token needed) are downloaded by the pack itself on first use into ComfyUI's
  models folder — on the pod that's `/workspace/iv/comfy/models/WorldMirror-V2/`, i.e. the network volume, so
  every later pod sees them. The files being present (`model.safetensors` + `config.json`) is the pack's own
  once-only marker.
- **Python deps** — the pack's `requirements.txt` installs with it (torch family excluded, as for every pack).

**Output:** the workflow ends in a **mesh GLB** — WorldMirror reconstructs the scene as a gaussian splat
(saved as `iv_world_<name>_00001_gaussians.ply` by `VNCCS_SavePLY`, kept as the debug/fallback copy), and
ComfyUI's built-in `SplatToMesh` → `SaveGLB` turn it into `iv_world_mesh_<name>_00001_.glb`, the artifact
`worlds.js` collects. One bridge was needed: the pack's splats are its own `VNCCS_SPLAT` type, which the core
splat nodes don't accept, so `IVSplatFromFile` (in the bundled ComfyUI-IV-Studio pack, v4) re-reads the saved
PLY as ComfyUI's own `SPLAT` using ComfyUI's own parser. `SplatToMesh`'s `resolution` (default **384**, range
64–768) trades detail against time/VRAM — it grows with resolution³; lower it if the pod struggles, raise it
for hero locations. `kernel` (default 5) can go up if sparse splats leave gaps in the surface.

**VRAM:** a 48 GB pod (L40S) is recommended. On a 24 GB card set `"low_vram_mode": true` (and lower
`target_size`) in the template's `VNCCS_WorldMirrorV2_3D` node, and consider a lower `resolution` on
`SplatToMesh`.

**Still to verify on the first spike run** (the node names and inputs above are taken from the pack's and
ComfyUI v0.45.6's source, not guessed, but both are fast-moving): that the boot's `install.py` gsplat build
succeeds on the pod image, that ComfyUI's PLY parser accepts the pack's gaussian PLY (both are standard 3DGS
PLY; a mismatch shows as an `IVSplatFromFile` error), and that the render's real output matches the
deterministic names the collect step expects.

Runs are recorded in the data folder's `worlds/worlds.json` with their files beside it.
