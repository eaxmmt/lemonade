# Made by Lemonade, which puts this in Blender's startup folder. Delete it to disconnect Blender from Lemonade.
"""Lets the agents in Lemonade make models in this Blender.

It connects to Lemonade, instead of waiting for connections, so no other program can send it anything. Both prove
that they know a key, which Lemonade makes each time it starts and keeps in a file only this Windows user can read.
"""

import ast
import base64
import builtins
import contextlib
import hashlib
import hmac
import io
import json
import os
import queue
import re
import secrets
import socket
import struct
import threading
import time
import traceback
import types
import zlib

import bpy
from mathutils import Matrix, Vector

LINK = os.path.join(os.environ.get("APPDATA", ""), "lemonade", "blender.json")
RETRY = 3
IMAGE_SIZE = 768
MAX_OUTPUT = 20_000
MAX_OBJECTS = 200
# In seconds. Blender is frozen while a script runs.
MAX_TIME = 120


# The connection. It has a thread of its own, but only Blender's main thread may touch the scene.


class Link:
    def __init__(self):
        self.stopped = threading.Event()
        self.requests = queue.Queue()
        self.socket = None
        threading.Thread(target=self.keep_open, daemon=True).start()

    def keep_open(self):
        while not self.stopped.is_set():
            # Lemonade isn't open, or just closed.
            with contextlib.suppress(OSError, ValueError, KeyError, TypeError):
                self.connect()
            self.stopped.wait(RETRY)

    def connect(self):
        with open(LINK, encoding="utf-8") as file:
            link = json.load(file)
        key = bytes.fromhex(link["key"])
        with socket.create_connection(("127.0.0.1", link["port"]), timeout=5) as connection:
            lines = connection.makefile("r", encoding="utf-8")
            theirs, ours = json.loads(lines.readline(1000))["nonce"], secrets.token_hex(32)
            prove = lambda who: hmac.new(key, f"{who} {theirs} {ours}".encode(), hashlib.sha256).hexdigest()
            send(connection, {"nonce": ours, "proof": prove("blender")})
            # Another program could be using the port of a Lemonade that's gone.
            if not hmac.compare_digest(json.loads(lines.readline(1000))["proof"], prove("lemonade")):
                return
            connection.settimeout(None)
            self.socket = connection
            try:
                for line in lines:
                    self.requests.put((connection, json.loads(line)))
            finally:
                self.socket = None

    def answer_waiting(self):
        """Runs on Blender's main thread. Returns when to run again, as Blender's timers want."""
        while not self.requests.empty():
            connection, request = self.requests.get()
            # Whoever asked is gone.
            if connection is not self.socket:
                continue
            try:
                answer = {"id": request["id"], "result": COMMANDS[request["command"]](**request["params"])}
            # Even a script that tries to exit mustn't end the timer, or Blender.
            except BaseException as error:
                answer = {"id": request["id"], "error": str(error) or type(error).__name__}
            with contextlib.suppress(OSError):
                send(connection, answer)
        return 0.1 if self.socket else 1.0

    def stop(self):
        self.stopped.set()
        if self.socket:
            with contextlib.suppress(OSError):
                self.socket.shutdown(socket.SHUT_RDWR)


def send(connection, message):
    connection.sendall((json.dumps(message) + "\n").encode())


# Scripts. They can change the scene, but not reach files, programs or the internet.

# What scripts can import, with the modules inside those that they get too.
MODULES = {
    "bmesh": ("ops", "types", "utils", "geometry"),
    "mathutils": ("bvhtree", "geometry", "interpolate", "kdtree", "noise"),
    **dict.fromkeys(("colorsys", "itertools", "math", "random"), ()),
}

# The rest of these can read or set attributes by names that nothing checked.
SOME_OF = {
    "collections": ("Counter", "OrderedDict", "defaultdict", "deque", "namedtuple"),
    "functools": ("cmp_to_key", "lru_cache", "partial", "reduce"),
    "json": ("dumps", "loads"),
}

OPERATORS = (
    "armature constraint curve curves font geometry lattice material mball mesh object pose rigidbody "
    "sculpt surface transform uv view3d world"
).split()

BUILTINS = (
    "__build_class__ abs all any ascii bin bool bytearray bytes callable chr classmethod complex dict divmod enumerate "
    "filter float format frozenset hash hex id int isinstance issubclass iter len list map max min next object oct ord "
    "pow property range repr reversed round set slice sorted staticmethod str sum super tuple type zip "
    "False None True NotImplemented Ellipsis"
).split()

# Every script goes by names it writes out, because it has no getattr. So these can't be reached some other way.
BLOCKED = re.compile(
    # Python's insides, which lead to everything else, and what finds things by a name in a text.
    r"_|(gi|cr|ag|tb|co)_|f_(back|builtins|code|generator|globals|locals|trace)|mro$"
    r"|(format|format_map|path_resolve)$|bl_rna_get"
    # Files.
    r"|.*(file_?path|file_?name|director(y|ies)|output_path|external)|(files|base_path|libraries|sequence_editor.*)$"
    r"|(load|save|reload|unpack|debug)(_|$)|new_(image|movie|sound)$|(factory|asset_libraries)$"
    # Code that runs later or outside this check, and the user's settings and clipboard.
    r"|(script|texts$|all_ids$|as_module|use_module$|from_string$|write$|driver|expression$|handlers$|timers$|keyconfigs)"
    r"|(operators$|active_operator|popup_|popover|draw_handler|draw_cursor|invoke_)"
    r"|(execute|invoke|modal|preferences|clipboard)$"
)


class Refused(Exception):
    pass


class TooSlow(BaseException):
    """Not an Exception, so scripts that catch those don't keep going."""


def check(name, line=None):
    if name and BLOCKED.match(name):
        where = f"Line {line}: " if line else ""
        raise Refused(
            f"{where}scripts can't use {name}. They can only change the scene, not reach files, settings, other code "
            "or names starting with _. Use export_model to save a model, and f-strings to format text."
        )


def check_script(tree):
    for node in ast.walk(tree):
        line = getattr(node, "lineno", None)
        if isinstance(node, ast.Attribute):
            check(node.attr, line)
        elif isinstance(node, (ast.Import, ast.ImportFrom)):
            for name in [getattr(node, "module", None) or "", *(alias.name for alias in node.names)]:
                for part in name.split("."):
                    check(part, line)
                    # Only an attribute goes through `guard_copy`.
                    if part == "copy":
                        raise Refused(f"Line {line}: scripts can't import copy. Use an object's own copy().")
        # It reads attributes that a class picks while the script runs.
        elif isinstance(node, ast.MatchClass):
            raise Refused(f"Line {line}: scripts can't match classes. Use isinstance.")
        elif isinstance(node, ast.Name) and node.id.startswith("__") and node.id != "__name__":
            check(node.id, line)


class Guard(ast.NodeTransformer):
    """Has every `new` and `copy` go through their guards, and every loop and function check the time. Nothing else can stop an endless one."""

    def visit_loop(self, node):
        self.generic_visit(node)
        in_time = ast.Expr(ast.Call(ast.Name("__check_time__", ast.Load()), [], []))
        node.body.insert(0, ast.fix_missing_locations(ast.copy_location(in_time, node)))
        return node

    # Python's own code can call a script's functions without end, such as a __next__.
    visit_For = visit_While = visit_FunctionDef = visit_loop

    def visit_Lambda(self, node):
        self.generic_visit(node)
        in_time = ast.Call(ast.Name("__check_time__", ast.Load()), [], [])
        node.body = ast.fix_missing_locations(ast.copy_location(ast.BoolOp(ast.And(), [in_time, node.body]), node.body))
        return node

    def visit_comprehension(self, node):
        self.generic_visit(node)
        # It has no body, only conditions.
        in_time = ast.Call(ast.Name("__check_time__", ast.Load()), [], [])
        node.ifs.insert(0, ast.fix_missing_locations(ast.copy_location(in_time, node.target)))
        return node

    def visit_Attribute(self, node):
        self.generic_visit(node)
        if node.attr not in {"new", "copy"} or not isinstance(node.ctx, ast.Load):
            return node
        guard = ast.Name(f"__guard_{node.attr}__", ast.Load())
        return ast.fix_missing_locations(ast.copy_location(ast.Call(guard, [node.value], []), node))


def guard_new(owner):
    def new(*args, **options):
        # These nodes read any file.
        if any(isinstance(value, str) and str.__contains__(value, "NodeImport") for value in (*args, *options.values())):
            raise Refused("Scripts can't use nodes that import files.")
        for option in options:
            check(option)
        return owner.new(*args, **options)

    return new


def guard_copy(owner):
    def copy(*args, **options):
        copied = owner.copy(*args, **options)
        # A context's copy has everything in it by name, even what's blocked. It can do that to other things too.
        if isinstance(copied, dict) and not isinstance(owner, dict):
            raise Refused("Scripts can't copy this.")
        return copied

    return copy


def open_part(module, parts=()):
    """What a module offers, without the modules that it happens to use itself."""
    offered = {
        name: value
        for name, value in vars(module).items()
        if not name.startswith("_") and (name in parts or not isinstance(value, types.ModuleType))
    }
    return types.SimpleNamespace(**offered)


def open_operators(group):
    """One group of Blender's operators, such as bpy.ops.mesh. Its class can't be told the group, or scripts could make others."""

    class Operators:
        def __getattr__(self, name):
            operator = getattr(getattr(bpy.ops, group), name)

            def run(*args, **options):
                for option in options:
                    check(option)
                return operator(*args, **options)

            run.poll = operator.poll
            return run

    return Operators()


def make_time_check():
    end = time.monotonic() + MAX_TIME

    def check_time():
        if time.monotonic() > end:
            raise TooSlow(f"stopped after {MAX_TIME} seconds. What it already changed is still there. Do less in each script.")
        return True

    return check_time


def make_endless(maker, check_time):
    """An endless iterator that checks the time. Python's own code can go through one without a loop, such as in sum()."""

    def endless(*args, **options):
        for item in maker(*args, **options):
            check_time()
            yield item

    return endless


def make_timed(call, check_time):
    def timed():
        check_time()
        return call()

    return timed


def make_scope(output):
    check_time = make_time_check()
    modules = {name: open_part(__import__(name), parts) for name, parts in MODULES.items()}
    for name, some in SOME_OF.items():
        modules[name] = types.SimpleNamespace(**{part: getattr(__import__(name), part) for part in some})
    for name in ("count", "cycle", "repeat"):
        setattr(modules["itertools"], name, make_endless(getattr(modules["itertools"], name), check_time))
    modules["bpy"] = types.SimpleNamespace(
        app=types.SimpleNamespace(version=bpy.app.version),
        context=bpy.context,
        data=bpy.data,
        ops=types.SimpleNamespace(**{group: open_operators(group) for group in OPERATORS}),
    )

    def find(name, _globals=None, _locals=None, wanted=(), _level=0):
        first, *rest = name.split(".")
        # Any deeper, it would no longer be about modules.
        if first not in modules or len(rest) > 1:
            raise ImportError(f"Scripts can only import {', '.join(sorted(modules))}, not {name}.")
        module = modules[first]
        # `import a.b` gives a, but `from a.b import c` needs b.
        for part in rest if wanted else ():
            module = getattr(module, part)
        return module

    errors = {name: value for name, value in vars(builtins).items() if isinstance(value, type) and issubclass(value, Exception)}
    offered = {name: getattr(builtins, name) for name in BUILTINS}
    # With two, it calls the first until that gives the second.
    offered["iter"] = lambda *args: iter(make_timed(args[0], check_time), args[1]) if len(args) == 2 else iter(*args)
    show = lambda *values, sep=" ", end="\n": print(*values, sep=sep, end=end, file=output)
    own = {"__import__": find, "__guard_new__": guard_new, "__guard_copy__": guard_copy, "__check_time__": check_time, "print": show}
    return {"__builtins__": {**errors, **offered, **own}, "__name__": "__main__", "bpy": modules["bpy"]}


def find_view():
    """A 3D viewport, with its window. Without one, there's nothing to draw in and many operators don't work."""
    for window in bpy.context.window_manager.windows:
        for area in window.screen.areas:
            if area.type == "VIEW_3D":
                region = next(region for region in area.regions if region.type == "WINDOW")
                return {"window": window, "area": area, "region": region}
    return None


def in_view():
    view = find_view()
    return bpy.context.temp_override(**view) if view else contextlib.nullcontext()


def run_script(code):
    tree = ast.parse(code, "script")
    check_script(tree)
    tree = Guard().visit(tree)
    output = io.StringIO()
    failure = None
    with in_view():
        try:
            exec(compile(tree, "script", "exec"), make_scope(output))
        except BaseException as error:
            lines = [entry.lineno for entry in traceback.extract_tb(error.__traceback__) if entry.filename == "script"]
            failure = f"{type(error).__name__} on line {lines[-1] if lines else '?'}: {error}"
        # Even a script that failed can have changed something.
        with contextlib.suppress(RuntimeError):
            bpy.ops.ed.undo_push(message="Lemonade")
    printed = output.getvalue()
    if len(printed) > MAX_OUTPUT:
        printed = printed[:MAX_OUTPUT] + "\n… cut, because it's too long."
    if failure:
        raise Refused(f"{printed}\n{failure}".strip())
    return {"text": printed.strip() or "Done. It printed nothing."}


# Looking and exporting.


def find_objects(names):
    missing = [name for name in names if name not in bpy.context.view_layer.objects]
    if missing:
        raise Refused(f"There's no object called {', '.join(missing)} in this scene.")
    return [bpy.context.view_layer.objects[name] for name in names]


def count_triangles(item):
    if item.type not in {"MESH", "CURVE", "SURFACE", "META", "FONT"}:
        return 0
    evaluated = item.evaluated_get(bpy.context.evaluated_depsgraph_get())
    mesh = evaluated.to_mesh()
    if mesh is None:
        return 0
    mesh.calc_loop_triangles()
    count = len(mesh.loop_triangles)
    evaluated.to_mesh_clear()
    return count


def round_all(values):
    return [round(value, 3) for value in values]


def get_scene_info(objects=None):
    bpy.context.view_layer.update()
    items = find_objects(objects) if objects else list(bpy.context.view_layer.objects)
    about = [
        {
            "name": item.name,
            "type": item.type,
            "location": round_all(item.matrix_world.translation),
            "size": round_all(item.dimensions),
            "triangles": count_triangles(item),
            "materials": [slot.material.name for slot in item.material_slots if slot.material],
            "modifiers": [modifier.type for modifier in item.modifiers],
            "parent": item.parent.name if item.parent else None,
            "visible": item.visible_get(),
        }
        for item in items[:MAX_OBJECTS]
    ]
    scene = bpy.context.scene
    selected = [item.name for item in bpy.context.view_layer.objects if item.select_get()]
    info = {"scene": scene.name, "objects": len(items), "selected": selected[:MAX_OBJECTS], "mode": bpy.context.mode, "shown": about}
    return {"text": json.dumps(info, ensure_ascii=False)}


# Where each view looks from.
VIEWS = {
    "front": (0, -1, 0),
    "back": (0, 1, 0),
    "left": (-1, 0, 0),
    "right": (1, 0, 0),
    "top": (0, 0, 1),
    "bottom": (0, 0, -1),
    "three_quarter": (0.7, -1, 0.6),
}


def look(views=("three_quarter", "front"), objects=None, shading="solid"):
    unknown = [view for view in views if view != "viewport" and view not in VIEWS]
    if unknown or shading not in {"solid", "material"}:
        raise Refused(f"There's no view or shading called {', '.join(unknown) or shading}.")
    place = find_view()
    if not place:
        raise Refused("Blender has no 3D viewport open. Ask the user to open one.")
    bpy.context.view_layer.update()
    space, region = place["area"].spaces.active, place["region"]
    if objects:
        items = find_objects(objects)
    else:
        items = [item for item in bpy.context.view_layer.objects if item.visible_get() and item.type not in {"CAMERA", "LIGHT", "EMPTY"}]
    corners = [item.matrix_world @ Vector(corner) for item in items for corner in item.bound_box]
    if not corners:
        raise Refused("There's nothing in the scene to look at.")
    kept = space.shading.type, space.shading.color_type, space.overlay.show_overlays
    try:
        space.shading.type = "MATERIAL" if shading == "material" else "SOLID"
        if shading == "solid":
            space.shading.color_type = "MATERIAL"
        space.overlay.show_overlays = False
        images = [draw(space, region, *aim(view, corners, space.region_3d)) for view in views]
    finally:
        space.shading.type = kept[0]
        # Only solid shading has one.
        with contextlib.suppress(TypeError):
            space.shading.color_type = kept[1]
        space.overlay.show_overlays = kept[2]
    return {"text": f"Seen from: {', '.join(views)}.", "images": images}


def aim(view, corners, region_3d):
    """The matrices that fit everything into a square picture."""
    if view == "viewport":
        return region_3d.view_matrix.copy(), region_3d.window_matrix.copy()
    low, high = (Vector(pick(corner[axis] for corner in corners) for axis in range(3)) for pick in (min, max))
    reach = max((high - low).length / 2, 0.001) * 1.05
    direction = Vector(VIEWS[view]).normalized()
    eye = (low + high) / 2 + direction * reach * 2
    # Up is Z, except from above and below, which keep X to the right as Blender's own views do.
    up = Vector((0, 0, 1)) if direction.x or direction.y else Vector((0, direction.z, 0))
    right = up.cross(direction).normalized()
    camera = Matrix.Translation(eye) @ Matrix((right, direction.cross(right), direction)).transposed().to_4x4()
    # Without perspective, so proportions can be compared. It sees from the eye to twice as far as the middle.
    near, far = reach * 0.01, reach * 4
    flat = Matrix.Diagonal((1 / reach, 1 / reach, -2 / (far - near), 1))
    flat[2][3] = -(far + near) / (far - near)
    return camera.inverted(), flat


def draw(space, region, view_matrix, window_matrix):
    import gpu

    width = height = IMAGE_SIZE
    if window_matrix == space.region_3d.window_matrix:
        scale = IMAGE_SIZE / max(region.width, region.height)
        width, height = max(1, round(region.width * scale)), max(1, round(region.height * scale))
    offscreen = gpu.types.GPUOffScreen(width, height)
    try:
        offscreen.draw_view3d(
            bpy.context.scene, bpy.context.view_layer, space, region, view_matrix, window_matrix, do_color_management=True
        )
        with offscreen.bind():
            # Always four channels. Blender writes that many whatever this says, past the end of a smaller buffer.
            pixels = gpu.state.active_framebuffer_get().read_color(0, 0, width, height, 4, 0, "UBYTE")
    finally:
        offscreen.free()
    pixels.dimensions = width * height * 4
    opaque = bytearray(pixels)
    opaque[3::4] = b"\xff" * (width * height)
    return base64.b64encode(make_png(bytes(opaque), width, height)).decode()


def make_png(pixels, width, height):
    row = width * 4
    # Blender's rows start at the bottom. The zero says that a row is stored as it is.
    rows = b"".join(b"\0" + pixels[at * row : (at + 1) * row] for at in reversed(range(height)))

    def chunk(kind, data):
        return struct.pack(">I", len(data)) + kind + data + struct.pack(">I", zlib.crc32(kind + data))

    header = struct.pack(">IIBBBBB", width, height, 8, 6, 0, 0, 0)
    return b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", header) + chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b"")


def export_model(file, objects):
    """Lemonade already checked where the file goes."""
    items = find_objects(objects)
    if not items:
        raise Refused("Name the objects to export.")
    layer = bpy.context.view_layer
    with in_view():
        if bpy.context.mode != "OBJECT":
            bpy.ops.object.mode_set(mode="OBJECT")
        selected, active = [item for item in layer.objects if item.select_get()], layer.objects.active
        try:
            for item in selected:
                item.select_set(False)
            for item in items:
                item.select_set(True)
            hidden = [item.name for item in items if not item.select_get()]
            if hidden:
                raise Refused(f"{', '.join(hidden)} can't be exported while hidden.")
            layer.objects.active = items[0]
            if file.lower().endswith(".fbx"):
                bpy.ops.export_scene.fbx(filepath=file, use_selection=True, path_mode="COPY", embed_textures=True)
            else:
                bpy.ops.export_scene.gltf(filepath=file, export_format="GLB", use_selection=True, export_apply=True)
        finally:
            for item in layer.objects:
                item.select_set(item in selected)
            layer.objects.active = active
    return {"text": f"Exported {len(items)} objects with {sum(map(count_triangles, items))} triangles to {file}."}


COMMANDS = {"get_scene_info": get_scene_info, "look": look, "run_script": run_script, "export_model": export_model}

link = None


def register():
    global link
    # Without a window, Blender is only doing one job, such as a render.
    if bpy.app.background:
        return
    link = Link()
    bpy.app.timers.register(link.answer_waiting, persistent=True)


def unregister():
    global link
    if link:
        link.stop()
        if bpy.app.timers.is_registered(link.answer_waiting):
            bpy.app.timers.unregister(link.answer_waiting)
    link = None
