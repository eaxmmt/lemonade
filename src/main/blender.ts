import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import type { BlenderStatus } from '../shared.ts'
import type { AskBlender } from './blenderLink.ts'
import type { AppTools } from './claude.ts'
import type { OwnServer } from './servers.ts'
import { isPlainFile } from './paths.ts'

/** Not just "blender", which users may have set up themselves. Codex would mix the two. */
export const BLENDER_SERVER = 'lemonade_blender'
const PREFIX = `mcp__${BLENDER_SERVER}__`

/** Why a thread may not use a tool, or null if it may. `take` keeps Blender for the thread, unless another has it. */
export function blenderRefusal(tool: string, take: () => boolean): string | null {
  if (!tool.startsWith(PREFIX) || take()) return null
  return 'Another thread is using Blender, and has it until it finishes. Do what you can without it, then ask the user to try again later.'
}

const OBJECTS = { type: 'array', items: { type: 'string' } }

/** Blender itself checks what else is in the input, and says what's wrong with it. */
const TOOLS: OwnServer['tools'] = [
  {
    name: 'get_scene_info',
    description: 'Lists the objects in the scene, with their size, position, triangles after modifiers, materials and modifiers.',
    inputSchema: { type: 'object', properties: { objects: { ...OBJECTS, description: 'Only these objects. Otherwise the first 200.' } } },
  },
  {
    name: 'look',
    description: 'Shows pictures of the scene. The views have no perspective, so proportions can be compared, and fit the objects into the picture.',
    inputSchema: {
      type: 'object',
      properties: {
        views: {
          type: 'array',
          items: { enum: ['three_quarter', 'front', 'back', 'left', 'right', 'top', 'bottom', 'viewport'] },
          minItems: 1,
          maxItems: 6,
          description: "Front looks along +Y. The viewport is what the user sees. Otherwise three_quarter and front.",
        },
        objects: { ...OBJECTS, description: 'Fits these into the picture, instead of everything. Others can still be in the way.' },
        shading: { enum: ['solid', 'material'], description: 'Solid is fast, with the plain viewport color of each material. Material shows its nodes and textures.' },
      },
    },
  },
  {
    name: 'run_script',
    description:
      'Runs a Python script in Blender, and returns what it prints. It can import bpy, bmesh, mathutils, math, random, colorsys, itertools, functools, collections and json. ' +
      'It can change the scene, but not reach files, settings or other programs, and has no getattr, open or str.format. Loops are stopped after 2 minutes.',
    inputSchema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] },
  },
  {
    name: 'export_model',
    description: "Saves objects as an .fbx or .glb file in the thread's folder, with their modifiers applied. Replaces a file that's already there.",
    inputSchema: {
      type: 'object',
      properties: { file: { type: 'string', description: "Its path, from the thread's folder or in full." }, objects: { ...OBJECTS, minItems: 1 } },
      required: ['file', 'objects'],
    },
  },
]

/** Blender's tools while it's open, or null. */
export function blenderTools(getBlender: () => AskBlender | null, folder: string): AppTools | null {
  if (!getBlender()) return null
  return {
    servers: {
      [BLENDER_SERVER]: {
        tools: TOOLS,
        async call(tool, input) {
          if (!TOOLS.some(({ name }) => name === tool)) throw new Error(`There's no tool called ${tool}.`)
          // It may have been closed or opened again since the turn started.
          const ask = getBlender()
          if (!ask) throw new Error("Blender isn't open anymore. Ask the user to open it.")
          return ask(tool, tool === 'export_model' ? { ...input, file: prepareExport(folder, input['file']) } : input)
        },
      },
    },
    // Neither can change anything or open a file.
    reading: ['get_scene_info', 'look'].map((name) => PREFIX + name),
    about:
      `Blender is open too. When asked for a 3D model, make it with the ${BLENDER_SERVER} tools. ` +
      "The scene may hold the user's own work, so don't delete or change what you didn't make, unless asked to.",
  }
}

/** The full path to export to, in a folder that's there. */
function prepareExport(folder: string, file: unknown): string {
  if (typeof file !== 'string' || !/\.(fbx|glb)$/i.test(file)) throw new Error('Export to an .fbx or .glb file.')
  if (!isPlainFile(folder, file)) throw new Error(`Models can only be exported into ${folder}.`)
  const full = path.resolve(folder, file)
  mkdirSync(path.dirname(full), { recursive: true })
  return full
}

/** The version of the newest Blender that its own installer put in Program Files. */
export function findBlender(folder = path.join(process.env['ProgramFiles'] ?? 'C:\\Program Files', 'Blender Foundation')): string | null {
  if (!existsSync(folder)) return null
  const versions = readdirSync(folder)
    .map((name) => /^Blender (\d+\.\d+)$/.exec(name)?.[1])
    .filter((version) => version !== undefined && existsSync(path.join(folder, `Blender ${version}`, 'blender.exe'))) as string[]
  return versions.sort((a, b) => b.localeCompare(a, undefined, { numeric: true }))[0] ?? null
}

/** Puts Lemonade's add-on where Blender starts it by itself. `addon` is its code. */
export function createBlenderSetup(addon: string, find = findBlender, settings = path.join(process.env['APPDATA'] ?? '', 'Blender Foundation', 'Blender')) {
  const fileOf = (version: string) => path.join(settings, version, 'scripts', 'startup', 'lemonade_blender.py')

  function getBlender(): BlenderStatus {
    const version = find()
    if (!version) return 'missing'
    return existsSync(fileOf(version)) ? 'ready' : 'notSetUp'
  }

  function setUpBlender(): void {
    const version = find()
    if (!version) throw new Error("Blender isn't installed.")
    mkdirSync(path.dirname(fileOf(version)), { recursive: true })
    writeFileSync(fileOf(version), addon)
  }

  return {
    getBlender,
    setUpBlender,
    /** Brings an add-on that's already there up to this Lemonade's. */
    updateBlender(): void {
      const version = find()
      if (version && existsSync(fileOf(version)) && readFileSync(fileOf(version), 'utf8') !== addon) setUpBlender()
    },
  }
}
