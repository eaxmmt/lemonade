import Markdown from 'markdown-to-jsx/react'
import { createContext, memo, useContext, useEffect, useMemo, useState, type ReactElement, type ReactNode } from 'react'
import { Code } from './Code.tsx'
import { readFileLink, type FileLink } from './fileLinks.ts'
import { Icon } from './icons.tsx'
import { findLanguage } from './languages.ts'

/** Opens a file that a message links to. */
export const OpenFile = createContext<(link: FileLink) => void>(() => {})

/** A message's text, formatted. Finished ones don't render again while the next one streams. */
export const MessageText = memo(function MessageText({ text, streaming = false }: { text: string; streaming?: boolean }) {
  return (
    <Markdown
      className="markdown"
      options={{
        wrapper: 'div',
        forceWrapper: true,
        forceBlock: true,
        // Tags are shown as they were written, so nothing a message quotes can change the page.
        disableParsingRawHTML: true,
        disableFrontmatter: true,
        optimizeForStreaming: streaming,
        overrides: { a: Link, img: ImageLink, pre: CodeBlock, table: Table },
      }}
    >
      {text}
    </Markdown>
  )
})

/** Web links open in the browser, and files in their app. Others have nowhere to go. */
function Link({ href = '', children }: { href?: string; children?: ReactNode }) {
  const openFile = useContext(OpenFile)
  const link = readFileLink(href)
  if (link) {
    const { file, line } = link
    return (
      <a
        className="file-link"
        href={href}
        title={line === null ? file : `${file}:${line}`}
        onClick={(event) => {
          event.preventDefault()
          openFile(link)
        }}
      >
        <Icon name="file" />
        {children}
      </a>
    )
  }
  if (!href.startsWith('https://')) return <span title={href}>{children}</span>
  return (
    <a href={href} title={href} target="_blank" rel="noreferrer">
      {children}
    </a>
  )
}

/** Loading an image would tell its website that the reply was read. */
function ImageLink({ src, alt }: { src?: string; alt?: string }) {
  return <Link href={src}>{alt || src}</Link>
}

/** The code comes as an element of its own, with its language as a class. */
function CodeBlock({ children }: { children: ReactElement<{ className?: string; children?: string }> }) {
  const { className = '', children: code = '' } = children.props
  const name = /^language-(\S+)/.exec(className)?.[1] ?? ''
  const lines = useMemo(() => code.split('\n'), [code])
  return (
    <div className="code-block">
      <div className="code-bar">
        <span className="truncate">{name}</span>
        <CopyButton text={code} />
      </div>
      <pre tabIndex={0}>
        <code>
          <Code lines={lines} language={findLanguage(name)} />
        </code>
      </pre>
    </div>
  )
}

const COPY = { ready: ['copy', 'Copy code'], copied: ['check', 'Copied'], failed: ['close', "Couldn't copy"] } as const

function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<keyof typeof COPY>('ready')
  useEffect(() => {
    if (state === 'ready') return
    const timer = setTimeout(setState, 1200, 'ready')
    return () => clearTimeout(timer)
  }, [state])
  const [icon, label] = COPY[state]

  return (
    <button
      className="icon-button"
      aria-label={label}
      title={label}
      onClick={() => void navigator.clipboard.writeText(text).then(() => setState('copied'), () => setState('failed'))}
    >
      <Icon name={icon} />
    </button>
  )
}

function Table({ children }: { children?: ReactNode }) {
  return (
    <div className="table">
      <table>{children}</table>
    </div>
  )
}
