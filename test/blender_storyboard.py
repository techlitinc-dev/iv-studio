import json
import os
import tempfile
from types import SimpleNamespace
from unittest.mock import patch


class Strip:
    def __init__(self, name, path, channel, start):
        self.name = name
        self.path = path
        self.channel = channel
        self.frame_final_start = start
        self.frame_final_end = None
        self.props = {}

    def __setitem__(self, key, value):
        self.props[key] = value


class Strips:
    def __init__(self):
        self.items = []

    def new_image(self, name, path, channel, start):
        strip = Strip(name, path, channel, start)
        self.items.append(strip)
        return strip


class Markers:
    def __init__(self):
        self.items = []

    def new(self, name, frame):
        self.items.append((name, frame))
        return self.items[-1]


class Scene:
    def __init__(self, name):
        self.name = name
        self.props = {}
        self.render = SimpleNamespace(fps=24, fps_base=1)
        self.timeline_markers = Markers()
        self.strips = Strips()
        self.frame_start = 0
        self.frame_end = 0

    def sequence_editor_create(self):
        return SimpleNamespace(strips=self.strips, sequences=self.strips)

    def __setitem__(self, key, value):
        self.props[key] = value


class Texts:
    def __init__(self):
        self.items = []

    def new(self, name):
        text = SimpleNamespace(name=name, body="")
        text.write = lambda value: setattr(text, "body", value)
        self.items.append(text)
        return text


with tempfile.TemporaryDirectory(prefix="iv-vse-test-") as bundle:
    image_dir = os.path.join(bundle, "media", "storyboard", "SC03", "SC03_SH07")
    os.makedirs(image_dir)
    beats = []
    for index, (start, end) in enumerate(((0, 36), (36, 96), (96, 144)), 1):
        name = f"beat_0{index}.png"
        with open(os.path.join(image_dir, name), "wb") as fh:
            fh.write(b"png")
        beats.append({
            "beatId": f"beat_0{index}",
            "fromFrame": start,
            "toFrame": end,
            "image": f"media/storyboard/SC03/SC03_SH07/{name}",
            "sha256": "hash",
            "imageRevision": 1,
            "sourceFingerprint": "fingerprint",
            "action": f"Action {index}",
            "camera": "Medium close-up",
            "secondaryMotion": {"intensity": 1},
            "prompt": "prompt",
        })
    manifest = {
        "schemaVersion": 1,
        "storyboardRevision": 2,
        "sourceStoryRevision": 8,
        "fps": 24,
        "fpsBase": 1,
        "shots": [{"sceneId": "SC03", "shotId": "SC03_SH07", "startFrame": 0, "endFrame": 144, "beats": beats}],
    }
    with open(os.path.join(bundle, "storyboard.json"), "w", encoding="utf-8") as fh:
        json.dump(manifest, fh)

    scenes = []
    texts = Texts()
    bpy = SimpleNamespace(data=SimpleNamespace(scenes=SimpleNamespace(new=lambda name: scenes.append(Scene(name)) or scenes[-1]), texts=texts))
    with open("resources/blender/previz_build.py", encoding="utf-8") as fh:
        source = fh.read().rsplit("\nmain()", 1)[0]
    mathutils = SimpleNamespace(Vector=type("Vector", (), {}))
    with patch.dict("sys.modules", {"bpy": bpy, "mathutils": mathutils}):
        namespace = {}
        exec(compile(source, "previz_build.py", "exec"), namespace)
        scene = namespace["add_storyboard_reference"](bundle)

    assert scene.props["ivs_reference_only"] is True
    strips = scene.strips.items
    assert [strip.frame_final_start for strip in strips] == [1, 37, 97]
    assert [strip.frame_final_end for strip in strips] == [37, 97, 145]
    assert [strip.props["ivs_beat_id"] for strip in strips] == ["beat_01", "beat_02", "beat_03"]
    assert scene.frame_end == 144
    assert texts.items[0].body.startswith("IV STUDIO STORYBOARD — REFERENCE ONLY")
    print("ok  storyboard VSE strips have exact frames, metadata and reference isolation")
