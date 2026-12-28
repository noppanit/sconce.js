"""A made-up room for the demo and the tests: blender -b --factory-startup -P demo/room.py -- room.blend"""
import math
import sys

import bpy

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def paint(name, colour, rough=0.6, metal=0.0, glow=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    n = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs
    n["Base Color"].default_value = (*colour, 1)
    n["Roughness"].default_value, n["Metallic"].default_value = rough, metal
    n["Emission Color"].default_value, n["Emission Strength"].default_value = (*colour, 1), glow
    return mat


def finish(ob, name, mat, bevel=0.0):
    ob.name = name
    ob.data.materials.append(mat)
    if bevel:
        mod = ob.modifiers.new("Edge", "BEVEL")
        mod.width, mod.segments = bevel, 4
        bpy.ops.object.shade_auto_smooth(angle=math.radians(40))
    return ob


def box(name, size, at, mat, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=at)
    ob = bpy.context.object
    ob.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False)
    return finish(ob, name, mat, bevel)


def tube(name, radius, height, at, mat, bevel=0.0, top=None):
    bpy.ops.mesh.primitive_cone_add(vertices=64, radius1=radius, radius2=radius if top is None else top, depth=height, location=at)
    ob = bpy.context.object
    if not bevel:
        bpy.ops.object.shade_auto_smooth(angle=math.radians(40))
    return finish(ob, name, mat, bevel)


def lamp(name, kind, at, watts, colour, size=0.05):
    data = bpy.data.lights.new(name, kind)
    data.energy, data.color = watts, colour
    if kind == "SUN":
        data.angle = 0.01
    else:
        data.shadow_soft_size = size
    ob = bpy.data.objects.new(name, data)
    ob.location = at
    scene.collection.objects.link(ob)
    return ob


wall, white, oak = paint("Wall", (0.72, 0.68, 0.61), 0.9), paint("White", (0.8, 0.8, 0.78), 0.5), paint("Oak", (0.33, 0.19, 0.10), 0.32)
green, brass, stone = paint("Green", (0.045, 0.13, 0.10), 0.85), paint("Brass", (0.85, 0.58, 0.25), 0.22, 1), paint("Stone", (0.035, 0.035, 0.04), 0.12)
wool, red = paint("Wool", (0.62, 0.55, 0.45), 1.0), paint("Red", (0.5, 0.07, 0.04), 0.45)

box("Slab", (5, 4.4, 0.1), (0, 0, -0.06), oak)
for i in range(22):      # boards, with a gap that catches a shadow
    box(f"Board.{i:03}", (5, 0.196, 0.012), (0, -2.1 + i * 0.2, -0.006), oak, 0.0015)
box("Ceiling", (5, 4.4, 0.1), (0, 0, 2.65), white)
box("North", (5, 0.1, 2.6), (0, 2.25, 1.3), wall)
box("South", (5, 0.1, 2.6), (0, -2.25, 1.3), wall)
box("West", (0.1, 4.6, 2.6), (-2.55, 0, 1.3), wall)
box("East low", (0.1, 4.6, 0.7), (2.55, 0, 0.35), wall)
box("East high", (0.1, 4.6, 0.3), (2.55, 0, 2.45), wall)
box("East left", (0.1, 1.3, 1.6), (2.55, 1.65, 1.5), wall)
box("East right", (0.1, 1.3, 1.6), (2.55, -1.65, 1.5), wall)
box("Window bar", (0.05, 0.04, 1.6), (2.53, 0, 1.5), white, 0.004)
for y in (-1, 1):
    box("Window side", (0.08, 0.05, 1.6), (2.53, y * 0.98, 1.5), white, 0.004)
box("Skirting", (5, 0.015, 0.09), (0, 2.192, 0.045), white, 0.003)

box("Rug", (2.7, 1.9, 0.012), (0, 0.1, 0.0065), wool, 0.005)
box("Sofa seat", (2.1, 0.85, 0.30), (0, 1.65, 0.27), green, 0.05)
box("Sofa back", (2.1, 0.24, 0.52), (0, 2.03, 0.56), green, 0.07)
for x in (-1, 1):
    box("Sofa arm", (0.2, 0.9, 0.48), (x * 1.1, 1.65, 0.36), green, 0.06)
    box("Cushion", (0.98, 0.70, 0.14), (x * 0.495, 1.58, 0.47), green, 0.055)
tube("Table top", 0.48, 0.035, (0.1, 0.25, 0.375), stone, 0.008)
tube("Table foot", 0.24, 0.35, (0.1, 0.25, 0.185), brass, 0, 0.07)
tube("Vase", 0.055, 0.22, (0.22, 0.32, 0.503), red, 0, 0.028)
box("Shelf", (0.36, 1.7, 0.6), (-2.3, 0.2, 0.31), oak, 0.004)
box("Ball stand", (0.1, 0.1, 0.02), (-2.3, 0.55, 0.62), stone, 0.004)
bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=32, radius=0.11, location=(-2.3, 0.55, 0.735))
bpy.ops.object.shade_smooth()
finish(bpy.context.object, "Ball", brass)
box("Frame", (1.3, 0.03, 0.85), (-0.15, 2.18, 1.55), stone, 0.004)
box("Picture", (1.2, 0.01, 0.75), (-0.15, 2.162, 1.55), white)
for x, z, w, h, m in ((-0.35, 1.6, 0.5, 0.45, red), (0.1, 1.5, 0.5, 0.35, green)):
    box("Shape", (w, 0.006, h), (x - 0.0, 2.156 - x * 0.004, z), m)

tube("Lamp foot", 0.14, 0.02, (1.75, 1.75, 0.01), brass, 0.004)
tube("Lamp pole", 0.011, 1.35, (1.75, 1.75, 0.69), brass)
shade = tube("Lamp", 0.19, 0.24, (1.75, 1.75, 1.45), paint("Shade", (1.0, 0.72, 0.42), 0.9, 0, 2.2), 0, 0.14)
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.select_mode(type="FACE")
bpy.ops.object.mode_set(mode="OBJECT")
for f in shade.data.polygons:
    f.select = abs(f.normal.z) > 0.9
bpy.ops.object.mode_set(mode="EDIT")
bpy.ops.mesh.delete(type="FACE")      # open at both ends
bpy.ops.object.mode_set(mode="OBJECT")
lamp("Lamp.001", "POINT", (1.75, 1.75, 1.45), 38, (1.0, 0.62, 0.30), 0.04)
tube("Pendant", 0.10, 0.16, (0.1, 0.25, 1.75), brass, 0, 0.03)
tube("Cord", 0.004, 0.77, (0.1, 0.25, 2.215), stone)
lamp("Pendant.001", "POINT", (0.1, 0.25, 1.62), 26, (1.0, 0.72, 0.44), 0.035)
box("Neon", (0.02, 1.2, 0.02), (-2.47, 0.2, 1.7), paint("Neon", (1.0, 0.07, 0.35), 0.5, 0, 30))
sun = lamp("Sun", "SUN", (6, 0, 4), 5, (1.0, 0.86, 0.68))
sun.rotation_euler = (0, math.radians(62), math.radians(14))

world = scene.world = bpy.data.worlds.new("World")
world.use_nodes = True
back = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND").inputs
back["Color"].default_value, back["Strength"].default_value = (0.55, 0.74, 1.0, 1), 1.6
scene["room"] = [-2.5, -2.2, 0, 2.5, 2.2, 2.6]
scene.view_settings.view_transform, scene.view_settings.exposure = "AgX", 0.6
eye = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
scene.collection.objects.link(eye)
eye.location, eye.rotation_euler = (-1.2, -2.0, 1.45), (math.radians(80), 0, math.radians(-22))
eye.data.lens = 20
scene.camera = eye
bpy.ops.wm.save_as_mainfile(filepath=sys.argv[sys.argv.index("--") + 1])
