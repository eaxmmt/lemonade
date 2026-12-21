const PATHS = {
  plus: 'M8 3.25v9.5M3.25 8h9.5',
  chevron: 'M6 4l4 4-4 4',
  pencil: 'M10.5 3.5l2 2L6 12l-2.6.6L4 10z',
  check: 'M3.5 8.5l3 3 6-7',
  undo: 'M6 3.5L3 6.5l3 3M3 6.5h6.5a3 3 0 010 6H7',
  send: 'M8 12.75v-9.5M4 7.25l4-4 4 4',
  folder: 'M2 4.5h4l1.5 1.5H14v6.5H2z',
}

export function Icon({ name }: { name: keyof typeof PATHS }) {
  return (
    <svg className={`icon icon-${name}`} viewBox="0 0 16 16" aria-hidden="true">
      <path d={PATHS[name]} />
    </svg>
  )
}

export function Lemon() {
  return (
    <svg className="lemon" viewBox="0 0 16 16" aria-hidden="true">
      <path
        className="lemon-peel"
        d="M2.2 10.6C3.5 13 6 14.3 8.8 14C11.9 13.7 14.2 11 14 7.9C13.9 5.8 12.8 4 11.2 2.9L2.2 10.6Z"
      />
      <path d="M6.7 6.8L10.9 11.5M9.1 4.7L12.7 8.4M6.7 6.8L6.2 12.6" />
    </svg>
  )
}
