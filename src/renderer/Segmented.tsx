interface Props<T> {
  label: string
  value: T | undefined
  options: readonly (readonly [T, string])[]
  onChange: (value: T) => void
}

/** Picks one of a few options. */
export function Segmented<T extends string | number>({ label, value, options, onChange }: Props<T>) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map(([id, name]) => (
        <button key={id} aria-pressed={id === value} onClick={() => onChange(id)}>
          {name}
        </button>
      ))}
    </div>
  )
}
