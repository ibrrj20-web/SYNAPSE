import { useLayoutEffect, useRef, useState } from 'react'
import { newEntry, plain, sections, type Entry, type Section } from './entries'
import { Reading, Writing } from './Writing'
import { Control } from './Controls'
import type { NeuronNode } from './Neuron'
import './notebook.css'

const tabs = Object.keys(sections) as Section[]

export default function Notebook({ phase, node, entries, update, close, error, retry, download }: {
  phase:string; node: NeuronNode; entries: Entry[]; update: (entries: Entry[]) => void
  close: () => void; error?: string; retry: () => void; download: () => void
}) {
  const page = useRef<HTMLDialogElement>(null)
  const confirmation = useRef<HTMLDialogElement>(null)
  const [section, setSection] = useState<Section>('quotations')
  const [draft, setDraft] = useState<Entry>()
  const [deleting, setDeleting] = useState<Entry>()
  const [query, setQuery] = useState('')
  const [feedback, setFeedback] = useState('')
  const own = entries.filter(e => e.nodeId === node.id)
  const current = own.filter(e => e.section === section)
  const search = query.trim().toLowerCase()
  const results = search ? own.filter(e => [e.title,plain(e.body)].some(t => t.toLowerCase().includes(search))) : []

  useLayoutEffect(() => {
    const dialog = page.current!
    dialog.showModal()
    return () => dialog.close()
  }, [])
  useLayoutEffect(() => {
    if (deleting) confirmation.current?.showModal()
  }, [deleting])
  useLayoutEffect(() => {
    page.current!.scrollTop = 0
    setFeedback('')
  }, [section, draft?.id])

  function open(tab: Section, entry?: Entry) {
    setQuery('')
    setSection(tab)
    setDraft(entry)
    setFeedback('')
  }
  function change(fields: Partial<Entry>) {
    if (!draft) return
    const next = { ...draft, ...fields, updatedAt: new Date().toISOString() }
    next.draft = !plain(next.body).trim()
    setDraft(next)
    update(entries.some(e => e.id === next.id) ?
      entries.map(e => e.id === next.id ? next : e) : [...entries, next])
  }
  function move(entry: Entry, index: number) {
    const ordered = [...entries]
    const a = ordered.indexOf(entry), b = ordered.indexOf(current[index])
    if (a < 0 || b < 0) return
    ordered[a] = current[index]
    ordered[b] = entry
    update(ordered)
    setFeedback('Entry moved')
  }
  async function copy(e: Entry) {
    try {
      await navigator.clipboard.writeText(plain(e.body))
      setFeedback('Copied')
    } catch {
      setFeedback('Clipboard unavailable. Select the text to copy it manually.')
    }
  }
  const title = node.data.name
  return <dialog className="notebook" ref={page} aria-label="Notebook"
    onCancel={event => {
      event.preventDefault()
      if (deleting) setDeleting(undefined)
      else if (query) setQuery('')
      else if (draft) open(section)
      else close()
    }}>
    <div className="paper">
      <div className="notebook-bar">
        <button onClick={close} className="return"><span aria-hidden="true">←</span> Back to canvas</button>
        <span role="status" className="save-state">{phase !== 'Saved locally' ? phase : draft?.draft ?
          own.some(e => e.id === draft.id) ? 'Draft saved locally' : 'New entry' : '✓ Saved locally'}</span>
      </div>
      {error && <div role="alert" className="storage-error">{error}. Changes are unsaved. Keep this tab open.
        <button onClick={retry}>Retry saving</button><button onClick={download}>Download unsaved copy</button>
      </div>}
      <header>
        <div>
          <h1 dir="auto">{title}</h1>
          {node.data.type === 'book' && <p dir="auto">{node.data.author}</p>}
        </div>
        <label className="local-search">
          <svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="10" cy="10" r="6.5"/><path d="m15 15 6 6"/></svg>
          <input type="search" dir="auto" aria-label="Search notebook" placeholder="Search notebook"
            value={query} onChange={e => setQuery(e.target.value)}/>
        </label>
      </header>
      <nav aria-label="Notebook sections">
        {tabs.map(tab => <button key={tab} aria-current={!search && tab === section ? 'page' : undefined}
          onClick={() => open(tab)}>
          {sections[tab][0]}<span lang="ar" dir="rtl">{sections[tab][1]}</span>
        </button>)}
      </nav>
      {search ? <section className="matches">
        <h2>{results.length} {results.length === 1 ? 'result' : 'results'}</h2>
        {results.map(e => <button key={e.id} onClick={() => open(e.section,e)}>
          <small>{sections[e.section][0]}</small>
          {e.title && <strong dir="auto">{e.title}</strong>}
          <span dir="auto">{plain(e.body)}</span>
        </button>)}
      </section> : draft ? <section className="compose">
        <div className="line">
          <button onClick={() => open(section)}>← Entries</button>
          <button className="primary" disabled={draft.draft || !!error} onClick={() => open(section)}>Done</button>
        </div>
        <input aria-label="Entry title" placeholder="Title (optional)" className="entry-title" dir="auto"
          value={draft.title} onChange={e => change({ title: e.target.value })}/>
        <Writing key={draft.id} body={draft.body} change={body => change({ body })}/>
        <div className="references">
          <input dir="auto" aria-label="Page or range" placeholder="Page or range" value={draft.pages}
            onChange={e => change({ pages: e.target.value })}/>
          <input dir="auto" aria-label="Source" placeholder="Source" value={draft.source}
            onChange={e => change({ source: e.target.value })}/>
        </div>
        {draft.draft && <p className="draft-tip">Add text to finish this entry.</p>}
      </section> : <>
        <div className="line">
          <span role="status">{feedback || (current.length ? current.length + (current.length === 1 ? ' entry' : ' entries') : '')}</span>
          {current.length > 0 && <button className="primary" onClick={() => open(section,newEntry(node.id,section))}>+ New entry</button>}
        </div>
        {!current.length && <div className="blank">
          <Control icon="Open notebook" label="Create first entry" onClick={() => open(section,newEntry(node.id,section))}/>
          <p>No entries yet</p>
          <button className="primary" onClick={() => open(section,newEntry(node.id,section))}>+ New entry</button>
        </div>}
        {current.map((e, index) => <article key={e.id}>
          <div className="entry-row">
            <div className="entry-name">
              {e.draft && <small>Draft</small>}
              {e.title && <h2 dir="auto">{e.title}</h2>}
            </div>
            <div className="entry-actions">
              {index > 0 && <Control icon="Move up" onClick={() => move(e,index-1)}/>}
              {index+1 < current.length && <Control icon="Move down" onClick={() => move(e,index+1)}/>}
              <Control icon="Copy entry" onClick={() => void copy(e)}/>
              <Control icon="Rename" label="Edit entry" onClick={() => open(section,e)}/>
              <Control icon="Delete" label="Delete entry" onClick={() => setDeleting(e)}/>
            </div>
          </div>
          <Reading body={e.body}/>
          {(e.source || e.pages) && <div className="citation">
            {e.source && <bdi>{e.source}</bdi>}{e.pages && <span>p. <bdi>{e.pages}</bdi></span>}
          </div>}
        </article>)}
      </>}
    </div>
    {deleting && <dialog ref={confirmation} aria-label="Delete entry" onCancel={e => { e.stopPropagation(); setDeleting(undefined) }}>
      <h2>Delete entry?</h2>
      <p dir="auto">{(deleting.title || plain(deleting.body)).slice(0,160)}</p>
      <p>This cannot be undone.</p>
      <footer>
        <button onClick={() => setDeleting(undefined)}>Cancel</button>
        <button className="primary" onClick={() => {
          update(entries.filter(e => e.id !== deleting.id))
          setDeleting(undefined)
        }}>Delete</button>
      </footer>
    </dialog>}
  </dialog>
}
