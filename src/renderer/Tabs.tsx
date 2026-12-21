import type { ReactNode } from 'react'

interface Props<Tab extends string> {
  className: string
  label: string
  tabs: Record<Tab, ReactNode>
  current: Tab
  onChange: (tab: Tab) => void
}

export function Tabs<Tab extends string>({ className, label, tabs, current, onChange }: Props<Tab>) {
  return (
    <div className={className} role="group" aria-label={label}>
      {(Object.keys(tabs) as Tab[]).map((tab) => (
        <button key={tab} aria-pressed={tab === current} onClick={() => onChange(tab)}>
          {tabs[tab]}
        </button>
      ))}
    </div>
  )
}
