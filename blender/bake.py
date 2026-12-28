"""Bake every light of a Blender scene by itself, for bake-and-switch.

    blender -b room.blend -P bake.py -- --out public/room

Each lamp becomes a switch with its name in Blender ("Lamp" and "Lamp.001" are one switch, "lamp"), and so do glowing
materials (named after their object) and the world ("sky"). To name a switch yourself, give the object a custom property
"switch". Your .blend file is not changed.
"""
import argparse
import json
import math
import re
import sys
import tempfile
from pathlib import Path

import bpy
import numpy as np


def options():
    parser = argparse.ArgumentParser(prog="bake.py")
    parser.add_argument("--out", type=Path, required=True, help="folder for the web page")
    parser.add_argument("--size", type=int, default=2048, help="width and height of each light picture")
    parser.add_argument("--samples", type=int, default=128, help="light rays per spot; more is smoother and slower")
    parser.add_argument("--quality", type=int, default=95, help="of the light pictures, 1 to 100")
    parser.add_argument("--cpu", action="store_true", help="do not use the graphics card")
    return parser.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])


def switch_name(ob):
    name = str(ob.get("switch") or re.sub(r"\.\d+$", "", ob.name))
    return re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-") or "light"


def output(mat):
    return next((n for n in mat.node_tree.nodes if n.type == "OUTPUT_MATERIAL" and n.is_active_output), None) if mat and mat.node_tree else None


def glow_of(mat):
    """The input that sets how strongly a material glows, or None."""
    if not output(mat):
        return None
    for node in mat.node_tree.nodes:
        if node.type == "BSDF_PRINCIPLED":
            strength, colour = node.inputs["Emission Strength"], node.inputs["Emission Color"]
        elif node.type == "EMISSION":
            strength, colour = node.inputs["Strength"], node.inputs["Color"]
        else:
            continue
        if any(link for out in node.outputs for link in out.links) and strength.default_value > 0 and (colour.is_linked or max(colour.default_value[:3]) > 0):
            if strength.is_linked:
                raise SystemExit(f'"{mat.name}": the emission strength is driven by other nodes; give it a plain number')
            return strength
    return None


def prepare(scene):
    """Everything visible as plain meshes of its own, with a second set of UVs that share one picture."""
    seen = [ob for ob in scene.objects if ob.type in {"MESH", "CURVE", "SURFACE", "FONT", "META"} and not ob.hide_render and ob.visible_get()]
    bpy.ops.object.select_all(action="DESELECT")
    for ob in seen:
        ob.select_set(True)
    if not seen:
        raise SystemExit("There is nothing visible to bake in this scene")
    bpy.context.view_layer.objects.active = next((ob for ob in seen if ob.type == "MESH"), seen[0])
    bpy.ops.object.make_single_user(object=True, obdata=True)
    bpy.ops.object.convert(target="MESH")
    obs = [ob for ob in bpy.context.selected_objects if ob.type == "MESH" and ob.data.polygons]
    bpy.ops.object.select_all(action="DESELECT")
    for ob in obs:
        ob.select_set(True)
        if not ob.material_slots or not any(s.material for s in ob.material_slots):
            ob.data.materials.append(bpy.data.materials.get("Plain") or bpy.data.materials.new("Plain"))
        uvs = ob.data.uv_layers
        if not uvs:
            uvs.new(name="UVMap")
        # glTF counts the sets in order and bake-and-switch reads the second, so keep the one that is used and add ours.
        keep = next((u.name for u in uvs if u.active_render), uvs[0].name)
        for name in [u.name for u in uvs if u.name != keep]:
            uvs.remove(uvs[name])
        uvs.active = uvs.new(name="Baked")
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.002)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.003, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    return obs


def sources(scene, obs):
    """What gives light, by switch: a function for each thing that turns it on or off."""
    found, glow = {}, {}

    def add(name, turn):
        found.setdefault(name, []).append(turn)

    for ob in scene.objects:
        if ob.type == "LIGHT" and not ob.hide_render and ob.visible_get() and ob.data.energy > 0:
            add(switch_name(ob), lambda on, ob=ob: setattr(ob, "hide_render", not on))
    done = {}
    for ob in obs:
        for slot in ob.material_slots:
            strength = glow_of(slot.material)
            if strength is None:
                continue
            name = switch_name(ob)
            if done.setdefault(slot.material.name, name) != name:      # one material on two lamps: give the second its own
                slot.material = slot.material.copy()
                strength = glow_of(slot.material)
                done[slot.material.name] = name
            if slot.material.name not in glow:
                glow[slot.material.name] = name
                add(name, lambda on, s=strength, v=strength.default_value: setattr(s, "default_value", v if on else 0.0))
    world, sky = scene.world, None
    if world:
        inputs = [n.inputs["Strength"] for n in world.node_tree.nodes if n.type == "BACKGROUND"] if world.node_tree else []
        inputs = [i for i in inputs if not i.is_linked and i.default_value > 0]
        plain = [n.inputs["Color"] for n in world.node_tree.nodes if n.type == "BACKGROUND"] if world.node_tree else []
        if inputs and any(i.is_linked or max(i.default_value[:3]) > 0 for i in plain):
            for i in inputs:
                add("sky", lambda on, i=i, v=i.default_value: setattr(i, "default_value", v if on else 0.0))
            sky = "sky"
    if not found:
        raise SystemExit("This scene has no lights, glowing materials or world to bake")
    return found, glow, sky


def use_graphics_card(scene):
    """Bake on the fastest device this computer has. Returns its name."""
    settings = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA", "METAL", "HIP", "ONEAPI"):
        try:
            settings.compute_device_type = kind
        except TypeError:       # not on this kind of computer
            continue
        settings.get_devices()
        cards = [d for d in settings.devices if d.type == kind]
        if cards:
            for device in settings.devices:
                device.use = device.type == kind
            scene.cycles.device = "GPU"
            return cards[0].name
    return "the processor"


def pixels(image):
    data = np.empty(image.size[0] * image.size[1] * 4, np.float32)
    image.pixels.foreach_get(data)
    return data.reshape(image.size[1], image.size[0], 4)


def join(obs):
    """One mesh for the bake. Blender would start over for every object, which takes many times as long."""
    for ob in obs:
        own = next(u for u in ob.data.uv_layers if u.name != "Baked")
        for slot in ob.material_slots:
            for node in slot.material.node_tree.nodes if slot.material and slot.material.node_tree else ():
                if getattr(node, "uv_map", "") == own.name:
                    node.uv_map = "UVMap"
        own.name = "UVMap"      # meshes keep only UV sets of the same name together
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1:
        bpy.ops.object.join()
    obs[0].data.uv_layers["UVMap"].active_render = True
    return obs[0]


def pad(light, filled):
    """Fill the empty space around every patch with the light nearby, smoothly, so that no edge mixes with black.

    Blender can pad too, but in streaks, which its denoiser takes for detail and leaves noisy.
    """
    height, width = filled.shape
    if min(height, width) < 2 or height % 2 or width % 2 or filled.all():
        mean = light[filled].mean(axis=0) if filled.any() else 0
        return np.where(filled[..., None], light, mean)

    def halved(a):
        return a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]

    count = halved(filled.astype(np.float32))
    small = pad(halved(light * filled[..., None]) / np.maximum(count, 1)[..., None], count > 0)
    return np.where(filled[..., None], light, small.repeat(2, axis=0).repeat(2, axis=1))


def denoised(image, folder):
    """The same picture without the speckle of too few rays, by Blender's own denoiser."""
    was, post = bpy.context.window.scene, bpy.data.scenes.new("Denoise")
    camera = bpy.data.objects.new("Denoise", bpy.data.cameras.new("Denoise"))
    group = bpy.data.node_groups.new("Denoise", "CompositorNodeTree")
    try:
        post.collection.objects.link(camera)
        post.camera, post.render.engine, post.cycles.samples = camera, "CYCLES", 1
        post.render.resolution_x, post.render.resolution_y, post.render.resolution_percentage = *image.size, 100
        post.render.image_settings.file_format, post.render.image_settings.color_depth = "OPEN_EXR", "32"
        group.interface.new_socket(name="Image", in_out="OUTPUT", socket_type="NodeSocketColor")
        source, node, end = group.nodes.new("CompositorNodeImage"), group.nodes.new("CompositorNodeDenoise"), group.nodes.new("NodeGroupOutput")
        source.image = image
        group.links.new(source.outputs["Image"], node.inputs["Image"])
        group.links.new(node.outputs["Image"], end.inputs["Image"])
        post.compositing_node_group = group
        post.render.filepath = str(Path(folder) / "denoised.exr")
        bpy.context.window.scene = post
        bpy.ops.render.render(write_still=True)
        result = bpy.data.images.load(post.render.filepath, check_existing=False)
        light = pixels(result)[..., :3].copy()
        bpy.data.images.remove(result)
        return light
    finally:
        bpy.context.window.scene = was
        bpy.data.scenes.remove(post)
        bpy.data.objects.remove(camera, do_unlink=True)
        bpy.data.node_groups.remove(group)


def store(light, path, quality):
    """Save light as an 8-bit picture of its fourth root, each colour over its own full range. Returns that range."""
    light = np.nan_to_num(np.maximum(light, 0), posinf=0)
    most = light.max(axis=2)
    lit = most[most > 0]
    peak = float(np.percentile(lit, 99.9)) if lit.size else 1.0
    light = light * np.minimum(1, peak / np.maximum(most, 1e-9))[..., None]      # the last glaring spots keep their colour
    scale = np.maximum(light.reshape(-1, 3).max(axis=0), 1e-6)
    height, width = most.shape
    image = bpy.data.images.new(path.stem, width, height, alpha=False)
    image.colorspace_settings.name = "Non-Color"
    data = np.ones((height, width, 4), np.float32)
    data[..., :3] = (light / scale) ** 0.25
    image.pixels.foreach_set(data.ravel())
    image.file_format = "WEBP"
    image.save(filepath=str(path), quality=quality)
    bpy.data.images.remove(image)
    return [round(float(v), 6) for v in scale]


def main():
    args, scene = options(), bpy.context.scene
    args.out.mkdir(parents=True, exist_ok=True)
    scene.render.engine = "CYCLES"
    scene.cycles.samples, scene.cycles.use_adaptive_sampling = args.samples, False
    scene.cycles.device = "CPU"
    print("BAKE on", "the processor" if args.cpu else use_graphics_card(scene), flush=True)
    obs = prepare(scene)
    found, glow, sky = sources(scene, obs)
    if len(found) > 32:
        raise SystemExit(f"{len(found)} switches, and at most 32 fit. Give lights that belong together the same custom property \"switch\"")

    corners = np.array([ob.matrix_world @ v.co for ob in obs for v in ob.data.vertices])
    bpy.ops.export_scene.gltf(filepath=str(args.out / "room.glb"), export_format="GLB", use_selection=True, export_animations=False)
    whole = join(obs)

    atlas = bpy.data.images.new("Baked light", args.size, args.size, alpha=True, float_buffer=True)
    atlas.colorspace_settings.name = "Non-Color"
    for mat in {s.material for s in whole.material_slots if s.material}:
        if not mat.node_tree:
            mat.use_nodes = True
        node = mat.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = atlas
        mat.node_tree.nodes.active = node
    whole.data.uv_layers.active = whole.data.uv_layers["Baked"]
    lights = []
    with tempfile.TemporaryDirectory() as folder:
        for i, name in enumerate(sorted(found)):
            for other, turns in found.items():
                for turn in turns:
                    turn(other == name)
            print(f"BAKE {i + 1} of {len(found)}: {name}", flush=True)
            bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, margin=0, use_clear=True)
            raw = pixels(atlas)
            filled = raw[..., 3] > 0.5
            raw[..., :3], raw[..., 3] = pad(raw[..., :3], filled), 1
            atlas.pixels.foreach_set(raw.ravel())
            atlas.update()
            file = f"{name}.webp"
            lights.append({"name": name, "file": file, "scale": store(denoised(atlas, folder), args.out / file, args.quality)})
    for turns in found.values():
        for turn in turns:
            turn(True)

    # The room's walls, for reflections. Blender's z is up; the web's y is.
    inside = scene.get("room")      # optional: [x low, y low, z low, x high, y high, z high], if there is a garden outside
    low, high = (list(inside)[:3], list(inside)[3:]) if inside else (corners.min(axis=0), corners.max(axis=0))
    notes = {"format": 1, "model": "room.glb", "lights": lights, "glow": glow, "exposure": round(scene.view_settings.exposure, 3),
             "box": [[float(low[0]), float(low[2]), float(-high[1])], [float(high[0]), float(high[2]), float(-low[1])]]}
    if sky:
        back = next(n for n in scene.world.node_tree.nodes if n.type == "BACKGROUND")
        strength = back.inputs["Strength"].default_value
        colour = (0.8, 0.88, 1.0) if back.inputs["Color"].is_linked else back.inputs["Color"].default_value[:3]
        notes["sky"] = {"light": "sky", "color": [round(c * strength, 4) for c in colour]}
    (args.out / "room.json").write_text(json.dumps(notes, indent=1) + "\n")
    total = sum(f.stat().st_size for f in args.out.iterdir() if f.is_file())
    print(f"DONE {len(lights)} lights: {', '.join(l['name'] for l in lights)}. {total / 1e6:.1f} MB in {args.out}")


if __name__ == "__main__":
    main()
