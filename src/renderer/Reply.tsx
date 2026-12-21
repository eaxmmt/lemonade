import Markdown from 'markdown-to-jsx/react'
import { memo, type ReactNode } from 'react'

/** What an agent wrote, formatted. Finished replies don't render again while the next one streams. */
export const Reply = memo(function Reply({ text, streaming = false }: { text: string; streaming?: boolean }) {
  return (
    <Markdown
      className="message assistant"
      options={{
        wrapper: 'div',
        forceWrapper: true,
        forceBlock: true,
        // Tags are shown as they were written, so nothing an agent quotes can change the page.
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

/** Web links open in the browser. Others, such as links to files, have nowhere to go. */
function Link({ href, children }: { href?: string; children?: ReactNode }) {
  if (!href?.startsWith('https://')) return <span title={href}>{children}</span>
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
