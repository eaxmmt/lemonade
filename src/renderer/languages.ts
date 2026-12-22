import type { GRAMMARS } from './colors.ts'

export type Language = keyof typeof GRAMMARS

/** What else agents call each language, and the endings of its files. The grammars aren't here, because the window only needs the names. */
const NAMES: Record<Language, string> = {
  bash: 'sh shell zsh',
  c: '',
  cpp: 'c++ cc cxx h hh hpp inl',
  csharp: 'c# cs',
  css: 'uss',
  diff: 'patch',
  gdresource: 'tscn tres godot import',
  gdscript: 'gd godot-script',
  gdshader: 'gdshaderinc',
  glsl: 'vert frag comp geom',
  hlsl: 'cginc compute fx usf ush',
  html: 'htm',
  ini: 'cfg conf',
  javascript: 'js mjs cjs jsx',
  // Unreal's projects, Unity's assemblies, and s&box's projects and scenes.
  json: 'jsonc json5 uproject uplugin asmdef sbproj scene',
  // Lua in games is mostly Roblox's, whose grammar reads the rest too.
  luau: 'lua',
  markdown: 'md',
  powershell: 'ps ps1 pwsh',
  python: 'py',
  razor: 'cshtml',
  rust: 'rs',
  scss: '',
  shaderlab: 'shader',
  toml: '',
  tsx: '',
  typescript: 'ts mts cts',
  xml: 'csproj props targets rbxlx rbxmx svg uxml xaml',
  // Prefabs are YAML in Unity and JSON in s&box, which is YAML as well.
  yaml: 'yml unity prefab asset mat meta anim controller',
}

const byName = new Map(
  (Object.keys(NAMES) as Language[]).flatMap((language) => [language, ...NAMES[language].split(' ').filter(Boolean)].map((name) => [name, language] as const)),
)

/** The language with a name such as "C#" or "gd", or null if it isn't one that's colored. */
export const findLanguage = (name: string): Language | null => byName.get(name.toLowerCase()) ?? null

/** The language of a file, by its ending. */
export const languageOf = (file: string): Language | null => findLanguage(/\.([^.\\/]+)$/.exec(file)?.[1] ?? '')
