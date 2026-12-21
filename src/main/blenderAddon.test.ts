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
    ],
    0.3,
  )
  assert.match(answers[0]!, /^before\n+TooSlow on line 2: stopped after/)
  assert.match(answers[1]!, /^TooSlow on line 1/)
  assert.match(answers[2]!, /^TooSlow on line 3/)
})
