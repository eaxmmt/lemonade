import { useEffect, useState } from 'react'

/** An image that was sent in a message. */
export function SavedImage({ id }: { id: number }) {
  const [url, setUrl] = useState<string>()
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let closed = false
    let created: string | undefined
    window.lemonade.getImage(id).then(
      ({ type, data }) => {
        if (!closed) setUrl((created = URL.createObjectURL(new Blob([new Uint8Array(data)], { type }))))
      },
      () => setFailed(true),
    )
    return () => {
      closed = true
      if (created) URL.revokeObjectURL(created)
    }
  }, [id])

  if (failed) return <span className="muted">This image can't be shown.</span>
  return <img src={url} alt="Attached image" />
}
