/** What the right panel can show. */
export const TABS = { changes: 'Changes', vault: 'Vault', connections: 'Connections' }
export type Tab = keyof typeof TABS
export const ALL_TABS = Object.keys(TABS) as Tab[]

/** Which tabs are open. A tab is open once at most, in the strip or below it. */
export interface Layout {
  /** The strip at the top, from left to right. */
  tabs: Tab[]
  /** The one in the strip that's shown. Null when the strip is empty. */
  active: Tab | null
  /** The one that has the lower half, while the panel is split. */
  below: Tab | null
}

/** Shows a tab, which may have to be opened first. */
export function openTab(layout: Layout, tab: Tab): Layout {
  if (layout.below === tab) return layout
  return { ...layout, tabs: layout.tabs.includes(tab) ? layout.tabs : [...layout.tabs, tab], active: tab }
}

export function closeTab(layout: Layout, tab: Tab): Layout {
  if (layout.below === tab) return { ...layout, below: null }
  const at = layout.tabs.indexOf(tab)
  const tabs = layout.tabs.filter((other) => other !== tab)
  // The next one takes its place, or the one before if it was last.
  return { ...layout, tabs, active: layout.active === tab ? (tabs[at] ?? tabs.at(-1) ?? null) : layout.active }
}

/** Gives a tab the lower half. The one that had it goes back to the strip. */
export function moveBelow(layout: Layout, tab: Tab): Layout {
  const { below } = layout
  const rest = closeTab(layout, tab)
  return { ...(below && below !== tab ? openTab({ ...rest, below: null }, below) : rest), below: tab }
}

/** Ends the split, and shows the lower half's tab in the strip. */
export function moveUp(layout: Layout): Layout {
  return layout.below ? openTab({ ...layout, below: null }, layout.below) : layout
}

/** Reads a saved layout. Anything it can't make sense of is left out. */
export function parseLayout(saved: string | null): Layout {
  let found: Partial<Record<keyof Layout, unknown>> | null = null
  try {
    found = JSON.parse(saved ?? 'null')
  } catch {
    // Starts over.
  }
  if (!found || !Array.isArray(found.tabs)) return { tabs: [...ALL_TABS], active: 'changes', below: null }
  const { tabs: saw, active, below } = found as { tabs: unknown[]; active?: unknown; below?: unknown }
  const lower = ALL_TABS.find((tab) => tab === below) ?? null
  const tabs = [...new Set(saw)].filter((tab): tab is Tab => ALL_TABS.includes(tab as Tab) && tab !== lower)
  return { tabs, active: tabs.find((tab) => tab === active) ?? tabs[0] ?? null, below: lower }
}
