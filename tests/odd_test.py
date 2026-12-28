"""blender -b --factory-startup --python-exit-code 1 -P tests/odd_test.py

Scenes that real files are full of and a demo is not: hidden lamps, instances, mirrored objects, several UV sets, colours
made by Blender, light that no switch can turn off, files saved halfway through something.
"""
import json
import struct
import subprocess
import sys
import tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import bpy
import numpy as np

HERE = Path(__file__).resolve().parent


def lamp(name, at=(0, 0, 2), energy=60):
    data = bpy.data.lights.new(name, "POINT")
    data.energy = energy
    ob = bpy.data.objects.new(name, data)
    ob.location = at
    bpy.context.scene.collection.objects.link(ob)
    return ob


def cube(at, size=1.0, scale=(1, 1, 1), mat=None):
    bpy.ops.mesh.primitive_cube_add(size=size, location=at)
    ob = bpy.context.object
    ob.scale = scale
    ob.data.materials.append(mat or bpy.data.materials.new("Plain"))
    return ob


def shader(mat, kind="BSDF_PRINCIPLED"):
    mat.use_nodes = True
    return next(n for n in mat.node_tree.nodes if n.type == kind)


def plain():
    lamp("A")


def hidden():
    lamp("A")
    lamp("B").hide_set(True)
    lamp("C").hide_viewport = True
    cube((0, 0, 1.5), 0.9).hide_set(True)      # would stand between the lamp and the floor


def instances():
    group = bpy.data.collections.new("Group")
    for ob in (lamp("Inner", (0, 0, 1)), cube((0, 0, 0.3), 0.2)):
        for c in list(ob.users_collection):
            c.objects.unlink(ob)
        group.objects.link(ob)
    for x in (-1, 1):
        ob = bpy.data.objects.new("Placed", None)
        ob.instance_type, ob.instance_collection, ob.location = "COLLECTION", group, (x, 0, 0)
        bpy.context.scene.collection.objects.link(ob)
    # Four cubes scattered by geometry nodes.
    ob = cube((0, 0, 1))
    tree = bpy.data.node_groups.new("Scatter", "GeometryNodeTree")
    tree.interface.new_socket(name="Geometry", in_out="OUTPUT", socket_type="NodeSocketGeometry")
    grid, small, place, end = (tree.nodes.new(k) for k in ("GeometryNodeMeshGrid", "GeometryNodeMeshCube", "GeometryNodeInstanceOnPoints", "NodeGroupOutput"))
    grid.inputs["Vertices X"].default_value = grid.inputs["Vertices Y"].default_value = 2
    small.inputs["Size"].default_value = (0.1, 0.1, 0.1)
    tree.links.new(grid.outputs["Mesh"], place.inputs["Points"])
    tree.links.new(small.outputs["Mesh"], place.inputs["Instance"])
    tree.links.new(place.outputs["Instances"], end.inputs["Geometry"])
    ob.modifiers.new("Scatter", "NODES").node_group = tree


def mirrored():
    parent = bpy.data.objects.new("Parent", None)
    parent.scale = (1, -1, 1)
    bpy.context.scene.collection.objects.link(parent)
    a, b = cube((-1, 0, 1), 0.6, (-1, 1, 1)), cube((1, 0, 1), 0.6)
    a.name, b.name = "Mirrored", "Child"
    b.parent = parent
    lamp("A", (0, -1, 3))
    lamp("Held", (0, 0, 2)).parent = b


def uvs():
    image = bpy.data.images.new("Two", 8, 8)
    mat = bpy.data.materials.new("Two")
    end = shader(mat)
    look, where = mat.node_tree.nodes.new("ShaderNodeTexImage"), mat.node_tree.nodes.new("ShaderNodeUVMap")
    look.image, where.uv_map = image, "Colour"
    mat.node_tree.links.new(where.outputs["UV"], look.inputs["Vector"])
    mat.node_tree.links.new(look.outputs["Color"], end.inputs["Base Color"])
    ob = cube((0, 0, 1), mat=mat)
    ob.name = "Two"
    ob.data.uv_layers.new(name="Colour").uv.foreach_set("vector", np.full(48, 0.25, np.float32))
    ob.data.uv_layers.new(name="Unused")
    noise = bpy.data.materials.new("Made")
    made = shader(noise)
    noise.node_tree.links.new(noise.node_tree.nodes.new("ShaderNodeTexNoise").outputs["Color"], made.inputs["Base Color"])
    cube((1.2, 0, 1), 0.5, mat=noise)
    tint = bpy.data.materials.new("Tinted")
    end = shader(tint)
    look, change = tint.node_tree.nodes.new("ShaderNodeTexImage"), tint.node_tree.nodes.new("ShaderNodeHueSaturation")
    look.image = image
    tint.node_tree.links.new(look.outputs["Color"], change.inputs["Color"])
    tint.node_tree.links.new(change.outputs["Color"], end.inputs["Base Color"])
    cube((-1.2, 0, 1), 0.5, mat=tint)
    tint.node_tree.links.new(look.outputs["Alpha"], end.inputs["Alpha"])
    # The same material on objects that call their main set something else.
    for name, y in (("Other", 1.2), ("Another", -1.2)):
        other = cube((0, y, 1), 0.5, mat=mat)
        other.name, other.data.uv_layers[0].name = name, "Colour"
    lamp("A")


def names():
    lamp("ランプ")
    lamp("窓")
    lamp("Sky")
    lamp("Light 2")
    world = bpy.context.scene.world = bpy.data.worlds.new("World")
    world.use_nodes = True


def leak():
    group = bpy.data.node_groups.new("Glow", "ShaderNodeTree")
    group.interface.new_socket(name="Shader", in_out="OUTPUT", socket_type="NodeSocketShader")
    group.links.new(group.nodes.new("ShaderNodeEmission").outputs[0], group.nodes.new("NodeGroupOutput").inputs[0])
    mat = bpy.data.materials.new("Glow")
    end = shader(mat, "OUTPUT_MATERIAL")
    node = mat.node_tree.nodes.new("ShaderNodeGroup")
    node.node_tree = group
    mat.node_tree.links.new(node.outputs[0], end.inputs["Surface"])
    cube((0, 0, 1), 0.5, mat=mat)
    lamp("A")


def halfway():
    lamp("A")
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.render.bake.use_selected_to_active, scene.render.bake.target = True, "VERTEX_COLORS"
    for ob in scene.objects:
        ob.hide_select = ob.type == "MESH"
    bpy.context.view_layer.objects.active = bpy.data.objects["Floor"]
    bpy.ops.object.mode_set(mode="EDIT")


def bake(blend, out):
    run = subprocess.run([bpy.app.binary_path, "-b", str(blend), "-P", str(HERE.parent / "blender/bake.py"), "--", "--out", str(out), "--size", "128", "--samples", "64", "--cpu"], capture_output=True, text=True)
    return run.returncode, run.stdout + run.stderr


def glb(path):
    data = path.read_bytes()
    size = struct.unpack_from("<I", data, 12)[0]
    head, body = json.loads(data[20:20 + size]), data[28 + size:]

    def read(i):
        a = head["accessors"][i]
        v = head["bufferViews"][a["bufferView"]]
        return np.frombuffer(body, np.float32, a["count"] * 3, v.get("byteOffset", 0) + a.get("byteOffset", 0)).reshape(-1, 3)

    return head, read


def brightness(folder, name):
    one = next(l for l in json.loads((folder / "room.json").read_text())["lights"] if l["name"] == name)
    image = bpy.data.images.load(str(folder / one["file"]), check_existing=False)
    image.colorspace_settings.name = "Non-Color"
    data = np.empty(image.size[0] * image.size[1] * 4, np.float32)
    image.pixels.foreach_get(data)
    return float((data.reshape(-1, 4)[:, :3] ** 4 * np.array(one["scale"])).mean())


CASES = [plain, hidden, instances, mirrored, uvs, names, leak, halfway]
with tempfile.TemporaryDirectory() as held:
    held = Path(held)
    for case in CASES:
        bpy.ops.wm.read_factory_settings(use_empty=True)
        cube((0, 0, 0), scale=(4, 4, 0.1)).name = "Floor"
        case()
        bpy.ops.wm.save_as_mainfile(filepath=str(held / f"{case.__name__}.blend"))
    with ThreadPoolExecutor(3) as pool:
        done = dict(zip([c.__name__ for c in CASES], pool.map(lambda c: bake(held / f"{c.__name__}.blend", held / c.__name__), CASES)))
    for name, (code, said) in done.items():
        assert (code != 0) == (name == "leak"), f"{name}: exit {code}\n{said[-2500:]}"
    lights = {n: [l["name"] for l in json.loads((held / n / "room.json").read_text())["lights"]] for n in done if n != "leak"}

    assert "STOPPED: Something gives light that has no switch" in done["leak"][1], done["leak"][1][-2000:]
    assert lights["hidden"] == ["a"] and lights["halfway"] == ["a"], lights
    base = brightness(held / "plain", "a")
    for name in ("hidden", "halfway"):
        assert abs(brightness(held / name, "a") / base - 1) < 0.03, f"{name}: {brightness(held / name, 'a')} and {base}"
    assert lights["names"] == ["light-2", "sky", "world", "ランプ", "窓"], lights["names"]
    files = [l["file"] for l in json.loads((held / "names/room.json").read_text())["lights"]]
    assert len(set(files)) == 5, f"two lights share a picture: {files}"
    assert json.loads((held / "names/room.json").read_text())["sky"]["light"] == "world"

    head, read = glb(held / "instances/room.glb")
    assert lights["instances"] == ["inner"], lights["instances"]
    assert len(head["nodes"]) == 1 + 2 + 1, [n["name"] for n in head["nodes"]]
    corners = [sum(head["accessors"][p["attributes"]["POSITION"]]["count"] for p in head["meshes"][n["mesh"]]["primitives"]) for n in head["nodes"]]
    assert max(corners) == 4 * 24, f"the scattered cubes are missing: {corners}"

    head, read = glb(held / "mirrored/room.glb")
    for node in head["nodes"]:
        assert min(node.get("scale", [1])) > 0, node
        if node["name"] in ("Mirrored", "Child"):
            for part in head["meshes"][node["mesh"]]["primitives"]:
                at, facing = read(part["attributes"]["POSITION"]), read(part["attributes"]["NORMAL"])
                assert ((at * facing).sum(axis=1) > 0).all(), f"{node['name']} is inside out"
    child = next(n for n in head["nodes"] if n["name"] == "Child")
    assert np.allclose(child["translation"], (1, 1, 0), atol=1e-4), child       # where its mirrored parent puts it
    assert lights["mirrored"] == ["a", "held"]

    head, _ = glb(held / "uvs/room.glb")
    part = next(p for n in head["nodes"] if n["name"] == "Two" for p in head["meshes"][n["mesh"]]["primitives"])
    mat = head["materials"][part["material"]]
    assert mat["pbrMetallicRoughness"]["baseColorTexture"].get("texCoord") == 2, mat
    assert sorted(a for a in part["attributes"] if a.startswith("TEXCOORD")) == ["TEXCOORD_0", "TEXCOORD_1", "TEXCOORD_2"], part
    assert 'WARNING "Tinted": Base Color is made or changed by Blender (HUE_SAT)' in done["uvs"][1], done["uvs"][1][-2000:]
    assert 'WARNING "Tinted": its Alpha comes from an image' in done["uvs"][1]
    assert len([m for m in head["materials"] if m["name"].startswith("Two")]) == 2, "one copy for each UV set"
    other = next(p for n in head["nodes"] if n["name"] == "Other" for p in head["meshes"][n["mesh"]]["primitives"])
    assert head["materials"][other["material"]]["pbrMetallicRoughness"]["baseColorTexture"].get("texCoord", 0) == 0, "the second object reads the wrong UV set"
    assert 'WARNING "Made": Base Color is made or changed by Blender (TEX_NOISE)' in done["uvs"][1] and 'WARNING "Two"' not in done["uvs"][1], done["uvs"][1][-2000:]
    print(f"ok   odd scenes: {len(CASES)}")
sys.exit(0)
