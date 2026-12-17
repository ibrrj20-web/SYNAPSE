import { useEffect, useRef, useState } from 'react'
import type { Action } from './Neuron'
import { types, type Details } from './storage'

export function Editor({ busy, error, kind, data, count, connections, entries, close, commit }: {
  busy:boolean; error:string
  entries: number
  connections: number
  kind: Action['kind']; data?: Details; count: number; close: () => void; commit: (details: Details) => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const deleting = kind === 'delete'
  const creating = kind === 'add'
  const [type, setType] = useState<Details['type']>(creating ? data ? 'free' : 'root' : data!.type)
  const book = type === 'book'
  const label = book ? 'Book title' : type === 'root' ? 'Neuron name' : 'Name'
  const heading = deleting ? count ? 'Delete branch?' : 'Delete neuron?' :
    type === 'root' ? creating ? 'New neuron' : 'Rename neuron' : creating ? 'New branch' : 'Edit branch'
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    el.querySelector('input')?.select()
    return () => el.close()
  }, [])

  return <dialog ref={dialog} aria-labelledby="title" onCancel={e=>{ e.preventDefault(); close() }}>
    <form onSubmit={e => {
      e.preventDefault()
      if (deleting) return commit(data!)
      const fields = new FormData(e.currentTarget)
      const name = String(fields.get('name') ?? '').trim()
      const author = String(fields.get('author') ?? '').trim()
      if (name && (!book || author)) commit({ type, name, author: book ? author : undefined })
    }}>
      <h2 id="title">{heading}</h2>
      {deleting ? <>
        <p dir="auto">{data?.name}</p>
        <p>Notebook entries to delete (including drafts): {entries}</p>
        {connections > 0 && <p>This also removes {connections} linked synapse{connections === 1 ? '' : 's'}.</p>}
        {count > 0 && <p>This permanently deletes this neuron and {count} descendant{count === 1 ? '' : 's'}, including any hidden branches. This cannot be undone.</p>}
      </> : <>
        {type !== 'root' && <select aria-label="Branch type" value={type}
          onChange={e => setType(e.target.value as keyof typeof types)}>
          {Object.entries(types).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
        </select>}
        <input name="name" dir="auto" defaultValue={creating ? '' : data?.name} placeholder={label}
          aria-label={label} autoComplete="off" required pattern=".*\S.*" />
        {book && <input name="author" dir="auto" defaultValue={creating ? '' : data?.author}
          placeholder="Author name" aria-label="Author name" autoComplete="off" required pattern=".*\S.*" />}
      </>}
      {error && <p role="alert" style={{position:'static'}}>Operation cancelled. {error}</p>}
      <footer>
        <button disabled={busy} type="button" onClick={close}>Cancel</button>
        <button disabled={busy} className="primary">{deleting ? 'Delete' : creating ? 'Create' : 'Save'}</button>
      </footer>
    </form>
  </dialog>
}
