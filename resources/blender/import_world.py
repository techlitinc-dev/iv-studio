# Imports a generated world (GLB, or the WorldMirror pack's gaussian-splat PLY, which Blender reads as a colored
# point cloud) into an empty Blender scene and grounds it deterministically: the combined bounding box of the
# imported objects is translated so its lowest Z sits on 0 and its XY centre is the origin, so characters and
# cameras stage reliably. Reports one IVS_WORLD JSON line; --save writes the grounded scene as a .blend.
import json
import sys

import bpy
from mathutils import Vector

argv = sys.argv[sys.argv.index("--") + 1:]
world = argv[0]
save_as = argv[argv.index("--save") + 1] if "--save" in argv else None

bpy.ops.wm.read_factory_settings(use_empty=True)
before = set(bpy.data.objects)
if world.lower().endswith(".ply"):
    try:
        bpy.ops.wm.ply_import(filepath=world)
    except AttributeError:  # Blender before 4.1
        bpy.ops.import_mesh.ply(filepath=world)
else:
    bpy.ops.import_scene.gltf(filepath=world)
imported = [obj for obj in bpy.data.objects if obj not in before]
if not imported:
    raise SystemExit(f"Nothing was imported from {world}")

low = Vector((float("inf"),) * 3)
high = Vector((float("-inf"),) * 3)
for obj in imported:
    if obj.type != "MESH":
        continue
    for corner in obj.bound_box:
        point = obj.matrix_world @ Vector(corner)
        low = Vector(map(min, low, point))
        high = Vector(map(max, high, point))
if low.x > high.x:
    raise SystemExit(f"The world has no meshes: {world}")

offset = Vector((-(low.x + high.x) / 2, -(low.y + high.y) / 2, -low.z))
for obj in imported:
    if obj.parent is None:
        obj.location += offset
bpy.context.view_layer.update()

report = {
    "file": world,
    "dimensions": [round(v, 4) for v in (high - low)],
    "floor_z": 0.0,
    "center": [0.0, 0.0, round((high.z - low.z) / 2, 4)],
    "object_count": len(imported),
    "objects": [obj.name for obj in imported][:50],
}
if save_as:
    bpy.ops.wm.save_as_mainfile(filepath=save_as)
    report["blend"] = save_as
print("IVS_WORLD " + json.dumps(report))
