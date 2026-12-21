import Markdown from 'markdown-to-jsx/react'
import { createContext, memo, useContext, type ReactNode } from 'react'
import { readFileLink, type FileLink } from './fileLinks.ts'
import { Icon } from './icons.tsx'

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
        overrides: { a: Link, img: ImageLink, table: Table },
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

function Table({ children }: { children?: ReactNode }) {
  return (
    <div className="table">
      <table>{children}</table>
    </div>
  )
}
