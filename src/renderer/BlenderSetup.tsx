import { useCallback, useEffect, useState } from 'react'
import type { BlenderStatus } from '../shared.ts'

interface Props {
  /** Blender is open and connected. */
  open: boolean
  run: (change: () => Promise<unknown>) => Promise<boolean>
}

const STATUS: Record<BlenderStatus, string> = {
  missing: 'Not installed. Install it from blender.org first.',
  notSetUp: 'Lets threads make 3D models in Blender. Setting it up needs internet.',
  ready: 'Set up. Open Blender to connect it.',
}

/** Says how Blender is doing, and puts Lemonade's tools in it. */
export function BlenderSetup({ open, run }: Props) {
  const [status, setStatus] = useState<BlenderStatus>()
  const [settingUp, setSettingUp] = useState(false)

  const check = useCallback(async () => setStatus(await window.lemonade.getBlender()), [])
  useEffect(() => void run(check), [run, check])

  async function setUp(): Promise<void> {
    setSettingUp(true)
    await run(async () => {
      await window.lemonade.setUpBlender()
      await check()
    })
    setSettingUp(false)
  }

  return (
    <div className="tool provider-row">
      <div>
        <p>Blender</p>
        <p className="muted" role="status">
          {settingUp ? 'Setting up Blender. This can take a few minutes…' : open ? 'Connected' : status ? STATUS[status] : 'Checking…'}
        </p>
      </div>
      {!open && status && status !== 'missing' && (
        <button className={status === 'ready' ? 'text-button' : 'primary'} disabled={settingUp} onClick={setUp}>
          {status === 'ready' ? 'Set up again' : 'Set up Blender'}
        </button>
      )}
    </div>
  )
}
