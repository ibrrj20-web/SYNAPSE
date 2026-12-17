import { useEffect, useRef, useState, type PointerEvent } from 'react'
import { ViewportPortal, useReactFlow, type EdgeProps } from '@xyflow/react'
import type { Point, Synapse } from './storage'
import type { NeuronNode } from './Neuron'

function thread(a: Point, b: Point) {
  const dx = b.x - a.x, dy = b.y - a.y
  const bend = Math.min(.24, 120 / (Math.hypot(dx, dy) || 1))
  const x = dy * bend, y = -dx * bend
  return `M${a.x},${a.y} C${a.x+dx*.28+x},${a.y+dy*.28+y} ${b.x-dx*.32+x*.46},${b.y-dy*.32+y*.46} ${b.x},${b.y}`
}

export function Thread({ sourceX, sourceY, targetX, targetY }: EdgeProps) {
  const d = thread({ x: sourceX, y: sourceY }, { x: targetX, y: targetY })
  return <>
    <path d={d} className="thread"/>
    <path d={d} className="thread-hit"/>
  </>
}

function endpoint(element: Element | null) {
  return element?.closest('.react-flow__node')?.getAttribute('data-id')
}

export function useConnection(nodes: NeuronNode[], links: Synapse[], add: (link: Synapse) => void) {
  const flow = useReactFlow()
  const [active, setActive] = useState(false)
  const [source, setSource] = useState<string>()
  const [tip, setTip] = useState<Point>()
  const [message, setMessage] = useState('')
  const gesture = useRef<{ pointer: number; first: boolean } | null>(null)
  const origin = nodes.find(n => n.id === source)

  function reset(enable = false) {
    gesture.current = null
    setActive(enable)
    setSource(undefined)
    setTip(undefined)
    setMessage('')
  }

  useEffect(() => {
    if (!active) return
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') reset()
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [active])

  function choose(id: string) {
    if (!source) {
      setSource(id)
      setMessage('')
      return
    }
    if (source === id) return setMessage('Choose a different neuron')
    if (links.some(s => (s.source === source && s.target === id) || (s.source === id && s.target === source))) {
      setMessage('Already connected. Choose another neuron')
      return
    }
    add({ id: crypto.randomUUID(), source, target: id })
    reset()
  }

  function preview(event: PointerEvent) {
    const id = endpoint(document.elementFromPoint(event.clientX, event.clientY))
    setTip(nodes.find(n => n.id === id)?.position ??
      flow.screenToFlowPosition({ x: event.clientX, y: event.clientY }))
  }

  const handlers = active ? {
    onPointerDownCapture(event: PointerEvent<HTMLElement>) {
      const id = endpoint(event.target as Element)
      if (!id || !event.isPrimary || event.button !== 0) return
      event.preventDefault()
      event.stopPropagation()
      event.currentTarget.setPointerCapture(event.pointerId)
      gesture.current = { pointer: event.pointerId, first: !source }
      if (!source) choose(id)
      else preview(event)
    },
    onPointerMoveCapture(event: PointerEvent) {
      if (source && event.isPrimary) preview(event)
    },
    onPointerUpCapture(event: PointerEvent) {
      const start = gesture.current
      if (!start || start.pointer !== event.pointerId) return
      gesture.current = null
      const id = endpoint(document.elementFromPoint(event.clientX, event.clientY))
      if (id && (!start.first || id !== source)) choose(id)
      else if (!id) reset(true)
    },
    onPointerCancelCapture() { reset() }
  } : {}

  const line = origin && tip && <ViewportPortal>
    <svg className="thread-preview" aria-hidden="true">
      <path className="thread" d={thread(origin.position, tip)}/>
    </svg>
  </ViewportPortal>
  const hint = message || (source ? 'Choose a destination' : 'Drag between neurons or select two')
  return { active, source, reset, choose, handlers, line, hint }
}

export function SynapseEditor({ link, from, to, close, save, remove }: {
  link: Synapse; from: string; to: string; close: () => void
  save: (text: string) => void; remove: () => void
}) {
  const dialog = useRef<HTMLDialogElement>(null)
  const [draft, setDraft] = useState(link.explanation ?? '')
  const [deleting, setDeleting] = useState(false)
  useEffect(() => {
    const el = dialog.current!
    el.showModal()
    return () => el.close()
  }, [])
  return <dialog ref={dialog} className="synapse-editor" aria-labelledby="syn-title" onCancel={close}>
    <form onSubmit={event => {
      event.preventDefault()
      if (deleting) remove()
      else save(draft)
    }}>
      <h2 id="syn-title">{deleting ? 'Delete synapse?' : 'Synapse'}</h2>
      <div className="endpoints"><bdi>{from}</bdi><svg width="40" height="18" aria-hidden="true">
        <path className="thread" d="M2 14C20 14 20 4 38 4"/>
        <circle cx="3" cy="14" r="2.5"/><circle cx="37" cy="4" r="2.5"/>
      </svg><bdi>{to}</bdi></div>
      {deleting ? <p>This removes the connection and its explanation. Both neurons will stay on the canvas.</p> :
        <label>Explanation <span>(optional)</span>
          <textarea dir="auto" rows={5} value={draft} onChange={e => setDraft(e.target.value)}/>
        </label>}
      <footer>
        {!deleting && <button type="button" className="remove" onClick={() => setDeleting(true)}>Delete</button>}
        <button type="button" onClick={() => deleting ? setDeleting(false) : close()}>Cancel</button>
        <button className="primary">{deleting ? 'Delete synapse' : 'Save'}</button>
      </footer>
    </form>
  </dialog>
}
