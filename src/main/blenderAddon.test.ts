import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import path from 'node:path'
import { test } from 'node:test'
import { findBlender } from './blender.ts'

const ADDON = path.join(import.meta.dirname, '../../resources/blender/lemonade_blender.py')
const version = findBlender()

/** Runs each script as an agent would, in a Blender without a window, and gives what the agent hears back. */
function runScripts(scripts: string[], maxTime: number): string[] {
  const code = `
import importlib.util, json, sys
sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location("addon", ${JSON.stringify(ADDON)})
addon = importlib.util.module_from_spec(spec)
spec.loader.exec_module(addon)
addon.MAX_TIME = ${maxTime}
def run(script):
    try:
        return addon.run_script(script)["text"]
    except addon.Refused as error:
        return str(error)
print("ANSWERS" + json.dumps([run(script) for script in json.loads(${JSON.stringify(JSON.stringify(scripts))})]))`
  const blender = path.join(process.env['ProgramFiles'] ?? 'C:\\Program Files', 'Blender Foundation', `Blender ${version}`, 'blender.exe')
  const output = execFileSync(blender, ['--background', '--factory-startup', '--python-expr', code], { encoding: 'utf8', timeout: 60_000 })
  return JSON.parse(/^ANSWERS(.*)$/m.exec(output)![1]!)
}

test('scripts can change the scene, but not reach past it', { skip: !version && "Blender isn't installed" }, () => {
  const [made, texts, ...stars] = runScripts(
    [
      'import bpy\nfor x in range(3):\n  bpy.ops.mesh.primitive_cube_add(location=(x, 0, 0))\nprint(bpy.context.object.location.x)',
      'import bpy\nbpy.data.texts.new("x.py")',
      'from bpy.data import *\ntexts.new("x.py")',
      'from bpy.context import *\nprint(preferences)',
    ],
    60,
  )
  assert.equal(made, '2.0')
  assert.match(texts!, /can't use texts/)
  for (const star of stars) assert.match(star, /^ImportError on line 1/)
})

test('endless loops are stopped, even when they catch everything', { skip: !version && "Blender isn't installed" }, () => {
  const answers = runScripts(
    [
      'print("before")\nwhile True:\n  pass',
      'while True:\n  try:\n    while True:\n      pass\n  except:\n    pass',
      'import itertools\ndef go():\n  for x in itertools.count():\n    pass\ntry:\n  go()\nexcept Exception:\n  print("caught")',
      'print(any(x < 0 for x in iter(int, 1)))',
      'import itertools\nsum(itertools.count())',
      'any(iter(int, 1))',
      'class Endless:\n  def __iter__(self):\n    return self\n  def __next__(self):\n    return 0\nany(Endless())',
      'any(map(lambda x: 0, iter(int, 1)))',
      'def half(x):\n  """Halves."""\n  return x / 2\nprint(sorted([3, 1], key=lambda x: -x), half(4), list(iter([1])), (lambda: 0)())',
      'raw = iter(["1", "bad", "2", "-1"])\nsizes = iter(lambda: float(next(raw)), -1)\nwhile True:\n  try:\n    print(next(sizes))\n  except ValueError:\n    continue\n  except StopIteration:\n    break',
      'import itertools\nprint([x * y for x in range(3) for y in itertools.repeat(2, 2) if x], next(itertools.count(5)))',
    ],
    0.3,
  )
  assert.match(answers[0]!, /^before\n+TooSlow on line 2: stopped after/)
  assert.match(answers[1]!, /^TooSlow on line 1/)
  assert.match(answers[2]!, /^TooSlow on line 3/)
  assert.match(answers[3]!, /^TooSlow on line 1/)
  assert.match(answers[4]!, /^TooSlow on line 2/)
  for (const answer of answers.slice(5, 8)) assert.match(answer, /^TooSlow on line \d/)
  assert.equal(answers[8], '[3, 1] 2.0 [1] 0')
  assert.equal(answers[9], '1.0\n2.0')
  assert.equal(answers[10], '[2, 2, 4, 4] 5')
})

test('scripts have no other way to what is blocked', { skip: !version && "Blender isn't installed" }, () => {
  const answers = runScripts(
    [
      // Another group of operators, such as those that run files or open websites.
      'import bpy\nprint(type(bpy.ops.mesh)("wm").url_open)',
      'import bpy\nclass Other(type(bpy.ops.mesh)):\n  _group = "wm"\nprint(Other().url_open.poll())',
      // A context's copy finds everything by name, in anything.
      'import bpy\nprint(bpy.context.copy()["preferences"])',
      'import bpy\nprint(type(bpy.context).copy(bpy.data)["texts"])',
      'import bpy\nclass Mine(dict):\n  def copy(self):\n    return type(bpy.context).copy(bpy.data)\nprint(Mine().copy()["texts"])',
      'from bpy.context import copy\nprint(copy()["preferences"])',
      // These write to any path.
      'import bpy\nbpy.context.evaluated_depsgraph_get().debug_relations_graphviz(**{"file" + "path": "C:/no/such/folder/a.dot"})',
      'import bpy\nbpy.context.window_manager.popup_menu(print)',
    ],
    60,
  )
  assert.match(answers[0]!, /^TypeError on line 2/)
  // It's still the group it came from, which has no such operator.
  assert.match(answers[1]!, /^(AttributeError|KeyError|RuntimeError) on line 4|^False/)
  for (const answer of answers.slice(2, 5)) assert.match(answer, /^Refused on line \d: Scripts can't copy this/)
  assert.match(answers[5]!, /can't import copy/)
  assert.match(answers[6]!, /can't use debug_relations_graphviz/)
  assert.match(answers[7]!, /can't use popup_menu/)
})

test('scripts can still copy and make things', { skip: !version && "Blender isn't installed" }, () => {
  const [copied, made] = runScripts(
    [
      'import bpy\nmesh = bpy.data.meshes.new("a")\nitem = bpy.data.objects.new("b", mesh)\nprint(item.copy().name, mesh.copy().name, {1: 2}.copy(), [1].copy(), item.matrix_world.copy() == item.matrix_world, item.matrix_world.row[0].project(item.matrix_world.row[0]).x)',
      'import bpy, bmesh\nmaterial = bpy.data.materials.new(name="m")\nmaterial.use_nodes = True\nprint(material.node_tree.nodes.new("ShaderNodeTexNoise").type)\nshape = bmesh.new()\nbmesh.ops.create_cube(shape, size=1)\nprint(len(shape.copy().verts), bpy.ops.object.mode_set.poll())',
    ],
    60,
  )
  assert.equal(copied, 'b.001 a.001 {1: 2} [1] True 1.0')
  assert.match(made!, /^TEX_NOISE\n8 (True|False)$/)
})
