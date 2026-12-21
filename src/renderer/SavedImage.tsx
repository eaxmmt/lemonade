import { useEffect, useState } from 'react'

/** An image that was sent in a message. */
export function SavedImage({ id }: { id: number }) {
  const [url, setUrl] = useState<string>()

  useEffect(() => {
    let closed = false
    let created: string | undefined
    void window.lemonade.getImage(id).then(({ type, data }) => {
      if (!closed) setUrl((created = URL.createObjectURL(new Blob([new Uint8Array(data)], { type }))))
    })
    return () => {
      closed = true
      if (created) URL.revokeObjectURL(created)
    }
  }, [id])

  return <img src={url} alt="Attached image" />
}
