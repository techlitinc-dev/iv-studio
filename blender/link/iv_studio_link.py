# IV Studio Link — the simple Blender add-on. Two buttons, nothing else:
#   Import from IV Studio: pick a bundle (the app exports them) and the film builds into a NEW scene —
#     shot cameras on the timeline, storyboard sketches, prompts, script, voice lines. Your own scenes
#     in the file are never touched.
#   Export to IV Studio: renders any missing shot clips with your settings and drops a flag in the
#     bundle's out/ — the app (running anywhere) notices and attaches the clips to their shots as
#     guidance videos. No connection, no account, no setup.
# Install: Edit > Preferences > Add-ons > Install from Disk > this file. Then 3D viewport > N > IV Studio.
import json
import os
import runpy
import sys

import bpy

bl_info = {
    "name": "IV Studio Link",
    "author": "Infinite Variance",
    "version": (1, 1, 25),
    "blender": (4, 1, 0),
    "location": "3D Viewport > Sidebar (N) > IV Studio",
    "description": "Just import and export: bring a film in from Techlit Studio, send your renders back as guidance videos",
    "category": "Video",
}


def exports_dir():
    """The app's bundles folder, per OS (its data folder, blender/exports)."""
    if sys.platform == "darwin":
        base = os.path.expanduser("~/Library/Application Support")
    elif os.name == "nt":
        base = os.environ.get("APPDATA", "")
    else:
        base = os.environ.get("XDG_CONFIG_HOME", os.path.expanduser("~/.config"))
    for name in ("Techlit Studio", "IV Studio"):
        candidate = os.path.join(base, name, "blender", "exports")
        if os.path.isdir(candidate):
            return candidate
    return os.path.join(base, "Techlit Studio", "blender", "exports")


def bundle_items(self, context):
    root = exports_dir()
    items = []
    if os.path.isdir(root):
        for name in sorted(os.listdir(root), reverse=True):
            full = os.path.join(root, name)
            if os.path.isdir(full) and os.path.exists(os.path.join(full, "film.json")):
                items.append((full, name, ""))
    return items or [("", "No bundles yet — export from the app's Blender page first", "")]


class IVSLINK_OT_import(bpy.types.Operator):
    bl_idname = "ivslink.import_bundle"
    bl_label = "Import from IV Studio"
    bl_description = "Build the picked bundle into a new scene in this file (your own scenes stay untouched)"

    def execute(self, context):
        bundle = context.scene.ivslink_bundle
        script = os.path.join(bundle or "", "previz_build.py")
        if not bundle or not os.path.exists(script):
            self.report({"ERROR"}, "Pick a bundle first (export one from the app's Blender page).")
            return {"CANCELLED"}
        bpy.ops.scene.new(type="EMPTY")  # build beside your work, never over it
        old = sys.argv
        sys.argv = ["blender", "--", bundle, "--gui"]
        try:
            runpy.run_path(script, run_name="__main__")
        except SystemExit as err:
            self.report({"ERROR"}, str(err))
            return {"CANCELLED"}
        finally:
            sys.argv = old
        self.report({"INFO"}, "Built in a new scene. Design your set, render, then Export to IV Studio.")
        return {"FINISHED"}


class IVSLINK_OT_export(bpy.types.Operator):
    bl_idname = "ivslink.export_studio"
    bl_label = "Export to IV Studio"
    bl_description = "Render any missing shot clips and send them home — the app attaches them to their shots as guidance videos"

    def execute(self, context):
        scene = context.scene
        bundle = scene.get("ivs_bundle")
        if not bundle:
            self.report({"ERROR"}, "Import from IV Studio first — this scene has no bundle link.")
            return {"CANCELLED"}
        out_dir = os.path.join(bundle, "out")
        os.makedirs(out_dir, exist_ok=True)
        cams = [o for o in scene.objects if o.type == "CAMERA" and o.get("ivs_shot_id")]
        if not cams:
            self.report({"ERROR"}, "No shot cameras in this scene.")
            return {"CANCELLED"}
        rerender = bool(scene.get("ivslink_rerender"))
        old_cam, old_start, old_end, old_path = scene.camera, scene.frame_start, scene.frame_end, scene.render.filepath
        rendered = 0
        try:
            for cam in cams:
                label = str(cam.get("ivs_label") or cam.name)
                name = f"shot_{label.replace('.', '_')}.mp4"
                if not rerender and os.path.exists(os.path.join(out_dir, name)):
                    continue
                scene.camera = cam
                scene.frame_start = int(cam.get("ivs_frame_start") or scene.frame_start)
                scene.frame_end = int(cam.get("ivs_frame_end") or scene.frame_end)
                scene.render.filepath = os.path.join(out_dir, name)
                self.report({"INFO"}, f"Rendering {label}…")
                bpy.ops.render.render(animation=True)
                rendered += 1
        finally:
            scene.camera, scene.frame_start, scene.frame_end, scene.render.filepath = old_cam, old_start, old_end, old_path
        # the flag the app watches for: attach every clip in out/ to its shot as a guidance video
        with open(os.path.join(out_dir, "attach.json"), "w", encoding="utf-8") as fh:
            json.dump({"filmId": scene.get("ivs_film_id") or "", "rendered": rendered}, fh)
        self.report({"INFO"}, f"Sent home: {rendered} rendered now, every clip in out/ goes to its shot as a guidance video.")
        return {"FINISHED"}


class IVSLINK_PT_panel(bpy.types.Panel):
    bl_label = "IV Studio"
    bl_space_type = "VIEW_3D"
    bl_region_type = "UI"
    bl_category = "IV Studio"

    def draw(self, context):
        layout = self.layout
        scene = context.scene
        col = layout.column(align=True)
        col.prop(scene, "ivslink_bundle", text="")
        col.operator("ivslink.import_bundle", icon="IMPORT")
        layout.separator()
        if scene.get("ivs_bundle"):
            layout.label(text="Linked to a bundle.", icon="LINKED")
            layout.prop(scene, "ivslink_rerender", text="Render again over existing clips")
        layout.operator("ivslink.export_studio", icon="EXPORT")


CLASSES = (IVSLINK_OT_import, IVSLINK_OT_export, IVSLINK_PT_panel)


def register():
    bpy.types.Scene.ivslink_bundle = bpy.props.EnumProperty(items=bundle_items, name="Bundle")
    bpy.types.Scene.ivslink_rerender = bpy.props.BoolProperty(default=False)
    for cls in CLASSES:
        bpy.utils.register_class(cls)


def unregister():
    for cls in reversed(CLASSES):
        bpy.utils.unregister_class(cls)
    del bpy.types.Scene.ivslink_bundle
    del bpy.types.Scene.ivslink_rerender
