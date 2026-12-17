import { useEffect, useRef } from 'react'
import type { Action } from './Neuron'

export function Editor({ kind, name, close, commit }: {
  kind: Action['kind']; name: string; close: () => void; commit: (name: string) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const deleting = kind === 'delete'
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.querySelector('input')?.select()
    return () => el.close()
  }, [])

  return <dialog ref={dialog} aria-labelledby="title" onCancel={close}>
    <form onSubmit={e => {
      e.preventDefault()
      const value = String(new FormData(e.currentTarget).get('name') ?? '').trim()
      if (deleting || value) commit(value)
    }}>
      <h2 id="title">{deleting ? 'Delete neuron?' : kind === 'add' ? 'New neuron' : 'Rename neuron'}</h2>
      {deleting ? <p dir="auto">{name}</p> :
        <input name="name" dir="auto" defaultValue={name} placeholder="Neuron name"
          aria-label="Neuron name" autoComplete="off" required pattern=".*\S.*" />}
      <footer>
        <button type="button" onClick={close}>Cancel</button>
        <button className="primary">{deleting ? 'Delete' : kind === 'add' ? 'Create' : 'Save'}</button>
      </footer>
    </form>
  </dialog>
}
