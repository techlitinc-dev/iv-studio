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

    def __setattr__(self, key, value):
        if key == 'color' and len(value) != 4:
            raise ValueError('sequences of dimension 0 should contain 4 items, not 3')
        super().__setattr__(key, value)


class Strips:
    def __init__(self):
        self.items = []
        self.fail_movies = False

    def new_image(self, name, path, channel, start):
        strip = Strip(name, path, channel, start)
        self.items.append(strip)
        return strip

    def new_sound(self, name, path, channel, start):
        return self.new_image(name, path, channel, start)

    def new_movie(self, name, path, channel, start):
        if self.fail_movies:
            raise RuntimeError("unsupported movie")
        return self.new_image(name, path, channel, start)

    def new_effect(self, name, kind, channel, start, length=None):
        if length is None:
            raise TypeError('required parameter "length" to be a keyword argument!')
        strip = Strip(name, None, channel, start)
        strip.kind = kind
        strip.frame_final_end = start + length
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
        self.render = SimpleNamespace(fps=24, fps_base=1, ffmpeg=SimpleNamespace(audio_codec="NONE"))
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
    mathutils = SimpleNamespace(
        Matrix=type("Matrix", (), {}),
        Quaternion=type("Quaternion", (), {}),
        Vector=type("Vector", (), {}),
    )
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

    shot = {
        "action": "Maya enters screen-left and follows the butterfly toward the bright gap.",
        "staging": "Maya enters screen-left and moves toward screen-right past a fallen log.",
        "camera": "Wide, slow lateral track with her movement",
        "characters": ["Maya"],
    }
    stage = namespace["fallback_stage"](shot, {"cast": []})
    assert stage["people"][0]["x"] == -1.7
    assert stage["people"][0]["to"]["x"] == 1.7
    assert stage["camera"]["lens"] == "wide"
    assert stage["camera"]["move"] == "track-right"
    gesture = namespace["fallback_stage"]({"action": "Maya extends her left hand.", "staging": "Her body is facing screen-right; her left arm extends toward screen-right.", "characters": ["Maya"]}, {"cast": []})
    assert gesture["people"][0]["to"] is None, "an arm gesture is not body movement"
    assert gesture["people"][0]["facing"] == 90
    close = namespace["camera_from_text"]("Close-up, gentle handheld drift")
    assert close["lens"] == "close" and close["move"] == "handheld"
    low = namespace["camera_from_text"]("Wide, slow push in from a low angle")
    assert low["move"] == "push" and low["height"] == "low"
    scene_data = {
        "heading": "EXT. PINE FOREST CLEARING - DAY",
        "location": "Pine Forest Clearing",
        "elements": [{"text": "She steps over a fallen log."}],
        "shots": [shot],
    }
    film = {"locations": [{"name": "Pine Forest Clearing", "description": "Tall pines, moss and ferns."}]}
    description = namespace["scene_text"](film, scene_data).lower()
    assert "moss and ferns" in description and "fallen log" in description
    print("ok  written staging drives blocking, cameras and location dressing")

    voice_path = os.path.join(bundle, "line.wav")
    with open(voice_path, "wb") as fh:
        fh.write(b"wav")
    direction_scene = Scene("Dialogue and direction")
    direction_shot = {
        "id": "shot-1",
        "speaker": "Maya",
        "line": "Wait for me.",
        "action": "Maya turns back.",
        "staging": "Maya screen-left, facing right.",
        "camera": "Medium close-up, static",
        "animatorNotes": "Hold the look for twelve frames before speaking.",
        "voiceLine": {"file": voice_path},
    }
    namespace["add_sound_and_takes"](direction_scene, [{
        "shot": direction_shot,
        "label": "1.1",
        "start": 1,
        "end": 120,
        "sceneHeading": "EXT. BUS STOP - DAY",
        "sceneAnimatorNotes": "Keep the rain direction consistent.",
    }])
    by_name = {strip.name: strip for strip in direction_scene.strips.items}
    assert by_name["Line_1.1"].channel == 1
    assert direction_scene.render.ffmpeg.audio_codec == "AAC"
    assert by_name["Dialogue_1.1"].text == "Maya: Wait for me."
    assert by_name["Dialogue_1.1"].frame_final_end == 121
    assert "EXT. BUS STOP - DAY · Shot 1.1" in by_name["Direction_1.1"].text
    assert "Camera: Medium close-up, static" in by_name["Direction_1.1"].text
    assert "Hold the look for twelve frames" in by_name["Direction_1.1"].text
    namespace["add_script_block"]({
        "name": "Bus Stop",
        "scenes": [{
            "heading": "EXT. BUS STOP - DAY",
            "animatorNotes": "Keep the rain direction consistent.",
            "sceneNumber": 1,
            "shots": [{**direction_shot, "shotNumber": 1, "seconds": 5}],
        }],
    })
    script = texts.items[-1].body
    assert "Scene instructions: Keep the rain direction consistent." in script
    assert "Animator instructions: Hold the look for twelve frames before speaking." in script
    assert "Maya: Wait for me." in script
    print("ok  dialogue audio, scene/shot direction and animator notes reach the Blender sequencer")

    assert "bpy.ops.file.pack_all" not in source, "linked takes must not be packed into every scene file"
    direction_scene.strips.fail_movies = True
    direction_shot["state"] = {"final": {"path": voice_path}}
    namespace["add_sound_and_takes"](direction_scene, [{
        "shot": direction_shot,
        "label": "1.1",
        "start": 1,
        "end": 120,
        "sceneHeading": "EXT. BUS STOP - DAY",
        "sceneAnimatorNotes": "Keep the rain direction consistent.",
    }])
    assert "Take_1.1" not in {strip.name for strip in direction_scene.strips.items}
    assert "Dialogue_1.1" in {strip.name for strip in direction_scene.strips.items}
    print("ok  linked takes are not packed and an unreadable take cannot abort the scene")
