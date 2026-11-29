/**
 * main/blender/architecture/toolkit.ts
 * ─────────────────────────────────────────────────────────────────────────────
 * The architecture helper library injected into Architect-mode `execute` calls.
 *
 * These are deliberately small, deterministic Blender operations. The agent
 * composes them into a building script; it should not hand-write primitive soup
 * for every wall, mullion or roof profile.
 *
 * Naming convention: every helper takes a collection name so the export step can
 * map one collection to one GLB.
 */

export const ARCHITECTURE_TOOLKIT_PY = String.raw`import bpy
import math
from mathutils import Vector

# ── Collections & materials ──────────────────────────────────────────────────

EXPORT_ROOT = "QEDA_BUILD"

def _root_collection():
    root = bpy.data.collections.get(EXPORT_ROOT)
    if root is None:
        root = bpy.data.collections.new(EXPORT_ROOT)
        bpy.context.scene.collection.children.link(root)
    return root

def ensure_collection(name):
    if name == "__BUILDER_REFERENCE__" or name.startswith("__"):
        col = bpy.data.collections.get(name)
        if col is None:
            col = bpy.data.collections.new(name)
            bpy.context.scene.collection.children.link(col)
        return col
    root = _root_collection()
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        root.children.link(col)
    return col

def move_to_collection(obj, collection):
    col = ensure_collection(collection)
    for current in list(obj.users_collection):
        current.objects.unlink(obj)
    if col not in obj.users_collection:
        col.objects.link(obj)
    return obj

def clear_collection(name):
    col = bpy.data.collections.get(name)
    if col is None:
        return 0
    removed = 0
    for obj in list(col.all_objects):
        if obj.name in bpy.data.objects:
            bpy.data.objects.remove(obj, do_unlink=True)
            removed += 1
    return removed

def _principled(material):
    return next((node for node in material.node_tree.nodes if node.type == "BSDF_PRINCIPLED"), None)

def _set_socket(bsdf, names, value):
    for name in names:
        socket = bsdf.inputs.get(name)
        if socket is not None:
            socket.default_value = value
            return True
    return False

def mat(name, color, metallic=0.0, roughness=0.5, emission=None, alpha=1.0, transmission=0.0):
    material = bpy.data.materials.get(name)
    if material is None:
        material = bpy.data.materials.new(name)
    material.use_nodes = True
    bsdf = _principled(material)
    if bsdf is not None:
        _set_socket(bsdf, ["Base Color"], (*color, alpha))
        _set_socket(bsdf, ["Metallic"], metallic)
        _set_socket(bsdf, ["Roughness"], roughness)
        _set_socket(bsdf, ["Alpha"], alpha)
        if transmission:
            _set_socket(bsdf, ["Transmission Weight", "Transmission"], transmission)
        if emission is not None:
            _set_socket(bsdf, ["Emission Color", "Emission"], (*emission, 1.0))
            _set_socket(bsdf, ["Emission Strength"], 1.0)
    if alpha < 1.0:
        try:
            material.blend_method = "BLEND"
        except Exception:
            pass
    return material

def _assign(obj, material):
    if material is not None:
        obj.data.materials.append(material)
    return obj

def _select_only(obj):
    if bpy.context.object is not None and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj

def _recalc_normals(obj):
    _select_only(obj)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.mesh.normals_make_consistent(inside=False)
    bpy.ops.object.mode_set(mode="OBJECT")
    return obj

def _apply_scale(obj):
    _select_only(obj)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)

# ── Primitive helpers ────────────────────────────────────────────────────────

def box(name, size, location=(0, 0, 0), collection="Details", material=None, rotation=(0, 0, 0)):
    bpy.ops.mesh.primitive_cube_add(size=1, location=location, rotation=rotation)
    obj = bpy.context.active_object
    obj.name = name
    obj.dimensions = size
    _apply_scale(obj)
    move_to_collection(obj, collection)
    _assign(obj, material)
    return obj

def wall_with_openings(name, width, height, depth, openings, location=(0, 0, 0), collection="Stone Volumes", material=None):
    wall = box(name, (width, depth, height), location, collection, material)
    temp_collection = "__BUILDER_TEMP__"
    for index, opening in enumerate(openings or []):
        ox = float(opening.get("x", 0.0))
        oz = float(opening.get("z", height * 0.5))
        ow = float(opening.get("width", 1.0))
        oh = float(opening.get("height", 1.0))
        cutter = box(
            name + "_cut_" + str(index),
            (ow, depth + 0.4, oh),
            (location[0] + ox, location[1], location[2] - height / 2 + oz + oh / 2),
            temp_collection,
        )
        modifier = wall.modifiers.new(name="Opening", type="BOOLEAN")
        modifier.operation = "DIFFERENCE"
        modifier.object = cutter
        _select_only(wall)
        bpy.ops.object.modifier_apply(modifier=modifier.name)
        bpy.data.objects.remove(cutter, do_unlink=True)
    return wall

def curtain_wall(name, width, height, bays, transoms, location=(0, 0, 0), collection="Glazing", glass_material=None, frame_material=None, frame_size=0.07, depth=0.06):
    bays = max(1, int(bays))
    transoms = max(0, int(transoms))
    glass = box(name + "_Glass", (width, depth, height), location, collection, glass_material)
    frames = []
    for index in range(bays + 1):
        x = -width / 2 + width * index / bays
        frames.append(box(
            name + "_Mullion_" + str(index),
            (frame_size, depth * 1.8, height),
            (location[0] + x, location[1], location[2]),
            collection,
            frame_material,
        ))
    for index, z in enumerate(
        [-height / 2 + height * step / transoms for step in range(transoms + 1)]
        if transoms
        else [-height / 2, height / 2]
    ):
        frames.append(box(
            name + "_Transom_" + str(index),
            (width, depth * 1.8, frame_size),
            (location[0], location[1], location[2] + z),
            collection,
            frame_material,
        ))
    return glass, frames

def panel_grid(name, width, height, columns, rows, gap, depth, location=(0, 0, 0), collection="Stone Volumes", material=None):
    columns = max(1, int(columns))
    rows = max(1, int(rows))
    panel_w = max(0.05, (width - gap * (columns + 1)) / columns)
    panel_h = max(0.05, (height - gap * (rows + 1)) / rows)
    panels = []
    for row in range(rows):
        for column in range(columns):
            x = -width / 2 + gap + panel_w / 2 + column * (panel_w + gap)
            z = -height / 2 + gap + panel_h / 2 + row * (panel_h + gap)
            panels.append(box(
                name + "_" + str(row) + "_" + str(column),
                (panel_w, depth, panel_h),
                (location[0] + x, location[1], location[2] + z),
                collection,
                material,
            ))
    return panels

def slat_array(name, count, spacing, size, location=(0, 0, 0), axis="Z", collection="Details", material=None, rotation=(0, 0, 0)):
    count = max(1, int(count))
    slats = []
    for index in range(count):
        offset = (index - (count - 1) / 2) * spacing
        position = [location[0], location[1], location[2]]
        if axis == "X":
            position[0] += offset
        elif axis == "Y":
            position[1] += offset
        else:
            position[2] += offset
        slats.append(box(name + "_" + str(index), size, tuple(position), collection, material, rotation))
    return slats

def angled_column(name, base, top, width, depth, collection="Details", material=None):
    base_v = Vector(base)
    top_v = Vector(top)
    direction = top_v - base_v
    length = direction.length
    if length <= 1e-6:
        raise ValueError("angled_column base and top must differ")
    midpoint = (base_v + top_v) / 2
    bpy.ops.mesh.primitive_cube_add(size=1, location=midpoint)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (width, depth, length)
    obj.rotation_mode = "QUATERNION"
    obj.rotation_quaternion = direction.to_track_quat("Z", "Y")
    move_to_collection(obj, collection)
    _assign(obj, material)
    return obj

# ── Sweeps, shells and signs ─────────────────────────────────────────────────

def canopy_sweep(name, points, width, thickness, collection="Canopy", material=None):
    if len(points) < 2:
        raise ValueError("canopy_sweep needs at least two points")
    verts = []
    faces = []
    half_width = width / 2.0
    half_thickness = thickness / 2.0
    for point in points:
        x, y, z = point
        verts.extend([
            (x, y - half_width, z + half_thickness),
            (x, y + half_width, z + half_thickness),
            (x, y + half_width, z - half_thickness),
            (x, y - half_width, z - half_thickness),
        ])
    for index in range(len(points) - 1):
        a = index * 4
        b = (index + 1) * 4
        faces.extend([
            (a, b, b + 1, a + 1),
            (a + 3, a + 2, b + 2, b + 3),
            (a + 1, b + 1, b + 2, a + 2),
            (a, a + 3, b + 3, b),
        ])
    faces.extend([
        (0, 1, 2, 3),
        (len(verts) - 4, len(verts) - 1, len(verts) - 2, len(verts) - 3),
    ])
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    move_to_collection(obj, collection)
    _assign(obj, material)
    _recalc_normals(obj)
    return obj

def roof_shell(name, profile, length, thickness, collection="Roof", material=None):
    if len(profile) < 2:
        raise ValueError("roof_shell profile needs at least two points")
    half_length = length / 2.0
    verts = []
    faces = []
    for point in profile:
        x, z = point
        verts.extend([
            (x, -half_length, z),
            (x, half_length, z),
            (x, half_length, z - thickness),
            (x, -half_length, z - thickness),
        ])
    for index in range(len(profile) - 1):
        a = index * 4
        b = (index + 1) * 4
        faces.extend([
            (a, a + 1, b + 1, b),
            (a + 3, b + 3, b + 2, a + 2),
            (a, b, b + 3, a + 3),
            (a + 1, a + 2, b + 2, b + 1),
        ])
    faces.extend([
        (0, 3, 2, 1),
        (len(verts) - 4, len(verts) - 3, len(verts) - 2, len(verts) - 1),
    ])
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    move_to_collection(obj, collection)
    _assign(obj, material)
    _recalc_normals(obj)
    return obj

def sign_text(name, text, size=1.0, depth=0.05, location=(0, 0, 0), rotation=(math.radians(90), 0, 0), collection="Signage", material=None, align_x="CENTER", align_y="CENTER", font_path=None):
    curve = bpy.data.curves.new(name + "_Curve", type="FONT")
    curve.body = text
    curve.size = size
    curve.extrude = depth / 2.0
    curve.align_x = align_x
    curve.align_y = align_y
    if font_path:
        try:
            curve.font = bpy.data.fonts.load(font_path)
        except Exception:
            pass
    obj = bpy.data.objects.new(name, curve)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = location
    obj.rotation_euler = rotation
    move_to_collection(obj, collection)
    if material is not None:
        curve.materials.append(material)
    return obj

def join_collection(name, object_name=None, collection="Details"):
    col = bpy.data.collections.get(name)
    if col is None:
        return None
    objects = [obj for obj in col.all_objects if obj.type == "MESH"]
    if not objects:
        return None
    _select_only(objects[0])
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    joined = bpy.context.active_object
    joined.name = object_name or name
    move_to_collection(joined, collection)
    return joined

# ── Scene scaffolding (verification only) ───────────────────────────────────

def reference_camera(position, rotation_degrees, lens=50.0, sensor_width=36.0, name="__BuilderReferenceCamera"):
    col = ensure_collection("__BUILDER_REFERENCE__")
    camera = bpy.data.objects.get(name)
    if camera is None:
        data = bpy.data.cameras.new(name)
        camera = bpy.data.objects.new(name, data)
        col.objects.link(camera)
    for current in list(camera.users_collection):
        if current != col:
            current.objects.unlink(camera)
    if col not in camera.users_collection:
        col.objects.link(camera)
    camera.location = position
    camera.rotation_mode = "XYZ"
    camera.rotation_euler = tuple(math.radians(value) for value in rotation_degrees)
    camera.data.lens = lens
    camera.data.sensor_width = sensor_width
    bpy.context.scene.camera = camera
    return camera
`;

/**
 * A compact cheat sheet the agent can request before writing a building script.
 * Keep this in sync with the functions above.
 */
export const ARCHITECTURE_HELPERS_DOC = `Architecture helpers available inside builder.live.execute (Architect mode):

Collections / materials
- ensure_collection(name) — layer collections are nested under QEDA_BUILD.
- clear_collection(name)
- mat(name, color=(r,g,b), metallic=0, roughness=0.5, emission=None, alpha=1, transmission=0)

Primitives
- box(name, size=(w,d,h), location=(x,y,z), collection='Details', material=None, rotation=(x,y,z))
- wall_with_openings(name, width, height, depth, openings=[{x,z,width,height}], location, collection, material)
  x is measured from the wall centre; z is measured up from the wall bottom.
- curtain_wall(name, width, height, bays, transoms, location, collection, glass_material, frame_material, frame_size=0.07, depth=0.06)
- panel_grid(name, width, height, columns, rows, gap, depth, location, collection, material)
- slat_array(name, count, spacing, size, location, axis='Z', collection, material, rotation)
- angled_column(name, base=(x,y,z), top=(x,y,z), width, depth, collection, material)

Sweeps / shells / signs
- canopy_sweep(name, points=[(x,y,z), ...], width, thickness, collection='Canopy', material)
  Builds a rectangular-section ribbon through the centreline points.
- roof_shell(name, profile=[(x,z), ...], length, thickness, collection='Roof', material)
  Lofts a profile along Y with a solid thickness. Profile points must be ordered by X.
- sign_text(name, text, size=1, depth=0.05, location, rotation=(radians(90),0,0), collection='Signage', material, font_path=None)
  Real FONT object, not a texture. Convert to mesh before export if your exporter needs it.
- join_collection(name, object_name=None, collection='Details')

Verification-only
- reference_camera(position, rotation_degrees, lens=50, sensor_width=36)
  Creates __BuilderReferenceCamera inside __BUILDER_REFERENCE__; never export it.

Conventions
- meters, ground at Z=0, footprint centred on origin, front facade facing -Y.
- one semantic collection per exported layer: Stone Volumes, Glazing, Roof, Canopy, Signage, Details.
- all export layers are nested under QEDA_BUILD; the exporter only reads that root,
  so unrelated objects in the user's scene are never packaged.
- reference camera/lights go in __BUILDER_REFERENCE__, which the export step excludes.`;