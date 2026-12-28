"""blender -b --factory-startup --python-exit-code 1 -P tests/bake_test.py

A small room with two lamps that share a name, a glowing panel and a sky: are they the right switches, does the light add
up to what Blender bakes with everything on, and is the scene file left alone?
"""
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import bpy
import numpy as np

HERE = Path(__file__).resolve().parent


def scene(path):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    for at, size in (((0, 0, 0), (4, 4, 0.1)), ((0, 2, 1), (4, 0.1, 2)), ((0.6, 0, 0.5), (0.8, 0.8, 0.8))):
        bpy.ops.mesh.primitive_cube_add(size=1, location=at)
        bpy.context.object.scale = size
        bpy.context.object.data.materials.append(bpy.data.materials.new("Plain"))
    for x in (-1, 1):
        data = bpy.data.lights.new("Reading Lamp", "POINT")
        data.energy, data.color = 40, (1, 0.6, 0.3)
        ob = bpy.data.objects.new("Reading Lamp", data)
        ob.location = (x, -0.8, 1.5)
        bpy.context.scene.collection.objects.link(ob)
    bpy.ops.mesh.primitive_cube_add(size=0.3, location=(-1, 1, 1))
    mat = bpy.data.materials.new("Panel")
    mat.use_nodes = True
    n = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs
    n["Emission Color"].default_value, n["Emission Strength"].default_value = (0.2, 0.4, 1, 1), 6
    bpy.context.object.data.materials.append(mat)
    bpy.context.object["switch"] = "TV"
    world = bpy.context.scene.world = bpy.data.worlds.new("World")
    world.use_nodes = True
    next(n for n in world.node_tree.nodes if n.type == "BACKGROUND").inputs["Strength"].default_value = 0.4
    bpy.ops.wm.save_as_mainfile(filepath=str(path))


def light(folder, notes):
    total = 0
    for one in notes["lights"]:
        image = bpy.data.images.load(str(folder / one["file"]))
        image.colorspace_settings.name = "Non-Color"
        data = np.empty(image.size[0] * image.size[1] * 4, np.float32)
        image.pixels.foreach_get(data)
        total = total + data.reshape(-1, 4)[:, :3] ** 4 * np.array(one["scale"])
    return total


def bake(blend, out, *more):
    run = subprocess.run([bpy.app.binary_path, "-b", str(blend), "--python-exit-code", "1", "-P", str(HERE.parent / "blender/bake.py"), "--", "--out", str(out), "--size", "128", "--samples", "64", "--cpu", *more], capture_output=True, text=True)
    assert run.returncode == 0, run.stdout[-3000:] + run.stderr[-3000:]
    return json.loads((out / "room.json").read_text())


with tempfile.TemporaryDirectory() as held:
    held = Path(held)
    scene(held / "room.blend")
    before = (held / "room.blend").read_bytes()
    notes = bake(held / "room.blend", held / "each")
    assert [l["name"] for l in notes["lights"]] == ["reading-lamp", "sky", "tv"], notes["lights"]
    assert notes["glow"] == {"Panel": "tv"} and notes["sky"]["light"] == "sky" and notes["format"] == 1
    assert (held / "room.blend").read_bytes() == before, "the scene file was changed"
    # The same room as one switch: everything on at once.
    bpy.ops.wm.open_mainfile(filepath=str(held / "room.blend"))
    for ob in bpy.context.scene.objects:
        if ob.type == "LIGHT" or ob.get("switch"):
            ob["switch"] = "sky"
    bpy.ops.wm.save_as_mainfile(filepath=str(held / "one.blend"))
    whole = bake(held / "one.blend", held / "whole")
    assert [l["name"] for l in whole["lights"]] == ["sky"], whole["lights"]
    one, sum_ = light(held / "whole", whole), light(held / "each", notes)
    lit = one.max(axis=1) > np.median(one) * 0.2
    off = np.median(np.abs(sum_[lit] - one[lit]) / np.maximum(one[lit], 1e-3))
    assert off < 0.06, f"the lights do not add up: {off:.1%} off"
    assert abs(sum_[lit].mean() / one[lit].mean() - 1) < 0.04
    print(f"ok   bake: three switches add up to the whole, {off:.1%} apart")
sys.exit(0)
