"""Bake every light of a Blender scene by itself, for sconce.js.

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
import traceback
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix


OURS, MAIN = "sconce light", "sconce main"      # UV sets, by names nobody else uses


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
    return re.sub(r"[\W_]+", "-", name.lower()).strip("-") or "light"


def output(mat):
    return next((n for n in mat.node_tree.nodes if n.type == "OUTPUT_MATERIAL" and n.is_active_output), None) if mat and mat.node_tree else None


def glow_of(mat):
    """The inputs that set how strongly a material glows."""
    found = []
    for node in mat.node_tree.nodes if output(mat) else ():
        if node.type == "BSDF_PRINCIPLED":
            strength, colour = node.inputs["Emission Strength"], node.inputs["Emission Color"]
        elif node.type == "EMISSION":
            strength, colour = node.inputs["Strength"], node.inputs["Color"]
        else:
            continue
        if not any(out.links for out in node.outputs) or not (colour.is_linked or max(colour.default_value[:3]) > 0):
            continue
        if strength.is_linked:
            raise SystemExit(f'"{mat.name}": the emission strength is driven by other nodes; give it a plain number')
        if strength.default_value > 0:
            found.append(strength)
    return found


def visible(ob):
    return not ob.hide_render and ob.visible_get()


def tidy(scene):
    """Undo states a file can be saved in that would stop the bake or change it."""
    if bpy.context.mode != "OBJECT":
        bpy.context.view_layer.objects.active = bpy.context.view_layer.objects.active or bpy.context.object
        bpy.ops.object.mode_set(mode="OBJECT")
    for place, field in ((scene.render, "use_bake_multires"), (scene.render.bake, "use_multires")):     # moved in Blender 5
        if hasattr(place, field):
            setattr(place, field, False)
    for ob in scene.objects:
        ob.hide_select = False


def upstream(socket, seen=None):
    """Every node that feeds an input."""
    seen = set() if seen is None else seen
    for link in socket.links:
        if link.from_node not in seen:
            seen.add(link.from_node)
            for each in link.from_node.inputs:
                upstream(each, seen)
    return seen


def warn(mat):
    """Say what the web page will not show: glTF carries plain values and image textures, not Blender's own patterns."""
    end = output(mat)
    if not end:
        return
    shaders = [n for n in upstream(end.inputs["Surface"]) if n.type.startswith("BSDF_") or n.type == "GROUP"]
    if any(n.type not in {"BSDF_PRINCIPLED", "BSDF_TRANSPARENT"} for n in shaders):
        print(f'WARNING "{mat.name}": only a Principled BSDF reaches the web page as it looks here', flush=True)
    # What Blender's glTF export understands on the way from an image or a number to the shader.
    carried = {"TEX_IMAGE", "TEX_COORD", "UVMAP", "MAPPING", "NORMAL_MAP", "SEPARATE_COLOR", "SEPRGB", "RGB", "VALUE", "REROUTE"}
    for shader in (n for n in shaders if n.type == "BSDF_PRINCIPLED"):
        if shader.inputs["Alpha"].is_linked:
            print(f'WARNING "{mat.name}": its Alpha comes from an image, so it counts as see-through and gets no baked light. Unlink Alpha if it is solid', flush=True)
        for name in ("Base Color", "Roughness", "Metallic", "Normal", "Emission Color"):
            other = sorted({n.type for n in upstream(shader.inputs[name])} - carried)
            if other:
                print(f'WARNING "{mat.name}": {name} is made or changed by Blender ({", ".join(other)}) and may look different in the web page. Bake it to an image texture to be sure', flush=True)


def used_uvs(ob):
    """The names of the UV sets that an object's materials read, the ordinary one first."""
    uvs = ob.data.uv_layers
    first = next((u.name for u in uvs if u.active_render), uvs[0].name)
    named = [getattr(n, "uv_map", "") or (getattr(n, "attribute_name", "") if n.type == "ATTRIBUTE" else "")
             for s in ob.material_slots if s.material and s.material.node_tree for n in s.material.node_tree.nodes]
    return [first] + sorted({n for n in named if n in uvs and n != first})


def order_uvs(ob, used, main=MAIN):
    """Keep the UV sets in use, with ours second: glTF counts them in order and sconce.js reads the second."""
    uvs, kept = ob.data.uv_layers, {}
    for name in used:
        kept[name] = np.empty(len(ob.data.loops) * 2, np.float32)
        uvs[name].uv.foreach_get("vector", kept[name])
    while uvs:
        uvs.remove(uvs[0])
    for name in [used[0], OURS, *used[1:]]:
        uvs.new(name=main if name == used[0] else name)
    for name, data in kept.items():
        uvs[main if name == used[0] else name].uv.foreach_set("vector", data)
    for slot in ob.material_slots:
        for node in slot.material.node_tree.nodes if slot.material and slot.material.node_tree else ():
            for field in ("uv_map", "attribute_name"):
                if getattr(node, field, "") == used[0]:
                    setattr(node, field, main)
    uvs[main].active_render = True
    uvs.active = uvs[OURS]


def settle(ob, matrix):
    """Put an object where it is seen, without its parent, and without a mirrored or skewed transform."""
    ob.animation_data_clear()
    ob.constraints.clear()
    ob.parent = None
    turn = matrix.to_3x3()
    if ob.type == "MESH" and (turn.determinant() < 0 or not turn.is_orthogonal_axis_vectors):
        ob.data.transform(turn.to_4x4())
        if turn.determinant() < 0:
            ob.data.flip_normals()
        matrix = Matrix.Translation(matrix.to_translation())
    ob.matrix_world = matrix


def realise(obs):
    """Turn what geometry nodes scatter into real geometry; converting to a mesh would drop it."""
    group = bpy.data.node_groups.new("Realise", "GeometryNodeTree")
    for way in ("INPUT", "OUTPUT"):
        group.interface.new_socket(name="Geometry", in_out=way, socket_type="NodeSocketGeometry")
    start, real, end = (group.nodes.new(kind) for kind in ("NodeGroupInput", "GeometryNodeRealizeInstances", "NodeGroupOutput"))
    group.links.new(start.outputs[0], real.inputs["Geometry"])
    group.links.new(real.outputs["Geometry"], end.inputs[0])
    for ob in obs:
        if any(m.type == "NODES" for m in ob.modifiers):
            ob.modifiers.new("Realise", "NODES").node_group = group


def prepare(scene):
    """Everything visible as plain meshes of its own, with a second set of UVs that share one picture."""
    tidy(scene)
    # Instances (linked furniture, scattered leaves) become objects, lamps included.
    old, start = set(scene.objects), {ob for ob in scene.objects if visible(ob)}
    realise(start)
    bpy.ops.object.select_all(action="DESELECT")
    for ob in start:
        ob.select_set(True)
    if start:
        bpy.context.view_layer.objects.active = next(iter(start))
        bpy.ops.object.duplicates_make_real()
    here = start | {ob for ob in scene.objects if ob not in old and visible(ob)}
    seen = [ob for ob in here if ob.type in {"MESH", "CURVE", "SURFACE", "FONT", "META"}]
    lamps = [ob for ob in here if ob.type == "LIGHT"]
    if not seen:
        raise SystemExit("There is nothing visible to bake in this scene")
    bpy.ops.object.select_all(action="DESELECT")
    for ob in seen:
        ob.select_set(True)
    bpy.context.view_layer.objects.active = next((ob for ob in seen if ob.type == "MESH"), seen[0])
    bpy.ops.object.make_single_user(object=True, obdata=True)
    bpy.ops.object.convert(target="MESH")
    obs = sorted((ob for ob in bpy.context.selected_objects if ob.type == "MESH" and ob.data.polygons), key=lambda ob: ob.name)
    if not obs:
        raise SystemExit("There is nothing with a surface to bake in this scene")
    bpy.context.view_layer.update()
    places = [(ob, ob.matrix_world.copy()) for ob in [*obs, *lamps]]
    for ob, matrix in places:
        settle(ob, matrix)
    # What is hidden in the viewport would still give light and shade to a bake.
    for ob in scene.objects:
        if ob not in obs and ob not in lamps:
            ob.hide_render = True
    bpy.ops.object.select_all(action="DESELECT")
    for ob in obs:
        ob.select_set(True)
        if not any(s.material for s in ob.material_slots):
            ob.data.materials.append(bpy.data.materials.get("Plain") or bpy.data.materials.new("Plain"))
        if not ob.data.uv_layers:
            ob.data.uv_layers.new(name="UVMap")
    kept = [(ob, used_uvs(ob)) for ob in obs]       # read them all before any name changes
    copies = {}
    for ob, used in kept:
        for slot in ob.material_slots:      # a material that objects read through different UV sets becomes one for each set
            if slot.material:
                by_set = copies.setdefault(slot.material, {})
                if used[0] not in by_set:
                    by_set[used[0]] = slot.material.copy() if by_set else slot.material
                slot.material = by_set[used[0]]
    for ob, used in kept:
        order_uvs(ob, used)
    for mat in sorted({s.material for ob in obs for s in ob.material_slots if s.material}, key=lambda m: m.name):
        warn(mat)
    bpy.context.view_layer.objects.active = obs[0]
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.002)
    bpy.ops.uv.select_all(action="SELECT")
    bpy.ops.uv.average_islands_scale()
    bpy.ops.uv.pack_islands(margin=0.003, rotate=True)
    bpy.ops.object.mode_set(mode="OBJECT")
    return obs, lamps


def sources(scene, obs, lamps):
    """What gives light, by switch: a function for each thing that turns it on or off."""
    found, glow = {}, {}

    def add(name, turn):
        found.setdefault(name, []).append(turn)

    for ob in lamps:
        if ob.data.energy > 0:
            add(switch_name(ob), lambda on, ob=ob: setattr(ob, "hide_render", not on))
    done = {}
    for ob in obs:
        for slot in ob.material_slots:
            if not glow_of(slot.material):
                continue
            name = switch_name(ob)
            if done.setdefault(slot.material.name, name) != name:      # one material on two lamps: give the second its own
                slot.material = slot.material.copy()
                done[slot.material.name] = name
            if slot.material.name not in glow:
                glow[slot.material.name] = name
                for strength in glow_of(slot.material):
                    add(name, lambda on, s=strength, v=strength.default_value: setattr(s, "default_value", v if on else 0.0))
    sky, back = None, [n for n in scene.world.node_tree.nodes if n.type == "BACKGROUND"] if scene.world and scene.world.node_tree else []
    back = [n for n in back if not n.inputs["Strength"].is_linked and n.inputs["Strength"].default_value > 0
            and (n.inputs["Color"].is_linked or max(n.inputs["Color"].default_value[:3]) > 0)]
    if back:
        # A lamp that happens to be called Sky is not the sky, unless somebody said so with a custom property.
        chosen = {switch_name(ob) for ob in [*lamps, *obs] if ob.get("switch")}
        name = "world" if "sky" in found and "sky" not in chosen else "sky"
        sky = {"light": name, "color": sky_colour(back[0])}
        for node in back:
            i = node.inputs["Strength"]
            add(name, lambda on, i=i, v=i.default_value: setattr(i, "default_value", v if on else 0.0))
    if not found:
        raise SystemExit("This scene has no lights, glowing materials or world to bake")
    return found, glow, sky


def sky_colour(back):
    """What to show outside the windows: the world's colour, or the average of its picture."""
    colour = back.inputs["Color"].default_value[:3]
    if back.inputs["Color"].is_linked:
        colour = (0.8, 0.88, 1.0)
        image = next((n.image for n in upstream(back.inputs["Color"]) if n.type == "TEX_ENVIRONMENT" and n.image), None)
        if image and image.size[0]:
            light = pixels(image)[..., :3]
            if not image.is_float:      # 8-bit pictures hold screen values
                light = np.where(light <= 0.04045, light / 12.92, ((light + 0.055) / 1.055) ** 2.4)
            colour = np.minimum(light, np.percentile(light, 99)).reshape(-1, 3).mean(axis=0)     # without the sun's disc
    return [round(float(c) * back.inputs["Strength"].default_value, 4) for c in colour]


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
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1:
        bpy.ops.object.join()
    uvs = obs[0].data.uv_layers
    uvs[MAIN].active_render = True
    uvs.active = uvs[OURS]
    return obs[0]


def bake():
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, target="IMAGE_TEXTURES", save_mode="INTERNAL",
                        margin=0, use_clear=True, use_selected_to_active=False, use_cage=False, use_split_materials=False)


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
        post.render.compositor_device = "CPU"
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
    scene.cycles.use_adaptive_sampling = False
    scene.cycles.device = "CPU"
    print("BAKE on", "the processor" if args.cpu else use_graphics_card(scene), flush=True)
    obs, lamps = prepare(scene)
    found, glow, sky = sources(scene, obs, lamps)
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

    def only(name):
        for other, turns in found.items():
            for turn in turns:
                turn(other == name)

    # With every switch off it has to be dark. Light from anywhere else would be in every picture, and count many times.
    only(None)
    scene.cycles.samples = 4
    bake()
    left = pixels(atlas)[..., :3].max()
    if left > 1e-4:
        raise SystemExit("Something gives light that has no switch. Look for an emission shader inside a node group, a lamp or world whose "
                         "strength is set by other nodes or by a driver, or a glowing volume, and give it a plain number")
    scene.cycles.samples = args.samples
    lights = []
    with tempfile.TemporaryDirectory() as folder:
        for i, name in enumerate(sorted(found)):
            only(name)
            print(f"BAKE {i + 1} of {len(found)}: {name}", flush=True)
            bake()
            raw = pixels(atlas)
            filled = raw[..., 3] > 0.5
            raw[..., :3], raw[..., 3] = pad(raw[..., :3], filled), 1
            atlas.pixels.foreach_set(raw.ravel())
            atlas.update()
            file = f"{name}.webp" if name.isascii() else f"light_{i + 1}.webp"      # no switch name has a _
            lights.append({"name": name, "file": file, "scale": store(denoised(atlas, folder), args.out / file, args.quality)})

    # The room's walls, for reflections. Blender's z is up; the web's y is.
    inside = scene.get("room")      # optional: [x low, y low, z low, x high, y high, z high], if there is a garden outside
    low, high = (list(inside)[:3], list(inside)[3:]) if inside else (corners.min(axis=0), corners.max(axis=0))
    notes = {"format": 1, "model": "room.glb", "lights": lights, "glow": glow, "exposure": round(scene.view_settings.exposure, 3),
             "box": [[float(low[0]), float(low[2]), float(-high[1])], [float(high[0]), float(high[2]), float(-low[1])]]}
    if sky:
        notes["sky"] = sky
    (args.out / "room.json").write_text(json.dumps(notes, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    total = sum((args.out / f).stat().st_size for f in ["room.glb", "room.json", *(l["file"] for l in lights)])
    print(f"DONE {len(lights)} lights: {', '.join(l['name'] for l in lights)}. {total / 1e6:.1f} MB in {args.out}")


if __name__ == "__main__":
    # Blender by itself reports success even when a script fails.
    try:
        main()
    except SystemExit as stop:
        if stop.code not in (None, 0):
            print(f"STOPPED: {stop.code}" if isinstance(stop.code, str) else "", file=sys.stderr, flush=True)
            sys.exit(1)
    except Exception:
        traceback.print_exc()
        sys.exit(1)
