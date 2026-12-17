import { useEffect, useMemo, useRef, useState } from 'react'
import { useReactFlow, type Viewport } from '@xyflow/react'
import { fittedView } from './hierarchy'
import { Control } from './Controls'
import { StateMark } from './Learning'
import type { NeuronNode } from './Neuron'

export type Panel = 'compass' | 'search'

function withAncestors(nodes: NeuronNode[], ids: string[]) {
  const parents = new Map(nodes.map(n => [n.id,n.data.parentId]))
  const context = new Set<string>()
  for (const id of ids) {
    let cursor: string | null | undefined = id
    while (cursor && !context.has(cursor)) {
      context.add(cursor)
      cursor = parents.get(cursor)
    }
  }
  return context
}

// Leave space for the list, which sits above the canvas on small screens.
function framed(nodes: NeuronNode[]) {
  const narrow = innerWidth <= 720
  const inset = narrow ? Math.min(innerHeight * .34 + 42, 292) : 0
  const width = narrow ? innerWidth : innerWidth - 332
  const height = innerHeight - inset
  const view = fittedView(nodes, width, Math.max(height, 290))
  return { ...view, y: view.y + inset + (height - Math.max(height, 290)) / 2 }
}

export function useLocator(nodes: NeuronNode[]) {
  const flow = useReactFlow<NeuronNode>()
  const [panel,setPanel] = useState<Panel>()
  const [found,setFound] = useState<string>()
  const [highlight,setHighlight] = useState<string>()
  const timeout = useRef<number | undefined>(undefined)
  const origin = useRef<Viewport | undefined>(undefined)
  const active = useMemo(() => nodes.filter(n => n.data.learningState === 'learning'),[nodes])
  const context = useMemo(() => withAncestors(nodes, panel === 'compass' ?
    active.map(n => n.id) : found ? [found] : []), [nodes, panel, active, found])
  const dim = (id: string) => panel === 'compass' && context.size > 0 && !context.has(id)
  useEffect(() => () => window.clearTimeout(timeout.current), [])

  function fitActive() {
    if (!active.length) return
    const ids = withAncestors(nodes,active.map(n => n.id))
    void flow.setViewport(framed(nodes.filter(n => ids.has(n.id))))
  }
  function show(next?: Panel) {
    if (next === panel) next = undefined
    setFound(undefined)
    setHighlight(undefined)
    window.clearTimeout(timeout.current)
    if (panel && origin.current) void flow.setViewport(origin.current)
    if (next) origin.current ??= flow.getViewport()
    else origin.current = undefined
    setPanel(next)
    if (next === 'compass') fitActive()
  }
  function locate(node: NeuronNode) {
    setFound(node.id)
    setHighlight(node.id)
    window.clearTimeout(timeout.current)
    timeout.current = window.setTimeout(() => setHighlight(undefined), 2400)
    void flow.setViewport(framed([node]))
  }
  return { panel, active, context, dim, highlight, found, show, locate, fitActive, origin }
}

export function Locator({ locator, nodes, close, open }: {
  locator: ReturnType<typeof useLocator>; nodes: NeuronNode[]
  close: () => void; open: (id:string) => void
}) {
  const [query,setQuery] = useState('')
  const compass = locator.panel === 'compass'
  const term = query.trim().toLowerCase()
  const list = compass ? locator.active : term ? nodes.filter(n =>
    [n.data.name,n.data.author].some(value => value?.toLowerCase().includes(term))) : []
  return <aside className="locator" aria-label={compass ? 'Knowledge Compass' : 'Global search'}>
    <header>
      <h2>{compass ? 'Where am I?' : 'Search nodes'}</h2>
      <span lang="ar" dir="rtl">{compass ? 'أين أنا؟' : 'بحث'}</span>
      <button autoFocus={compass} aria-label="Close panel" onClick={close}>×</button>
    </header>
    {!compass && <input autoFocus type="search" aria-label="Find a node" dir="auto"
      placeholder="Name, book or author" value={query} onChange={e => setQuery(e.target.value)}
      onKeyDown={e => { if (e.key === 'Enter' && list[0]) locator.locate(list[0]) }}/>}
    {compass && !list.length && <p>Select a neuron, open Learning details and choose Currently Learning.</p>}
    {!compass && term && !list.length && <p>No matching nodes</p>}
    <div className="locations">
      {list.map(node => <div key={node.id} className={locator.found === node.id ? 'located' : ''}>
        <button className="destination" onClick={() => locator.locate(node)}>
          <StateMark state={node.data.learningState ?? 'unspecified'}/>
          <span><bdi>{node.data.name}</bdi>
            {node.data.author && <small dir="auto">{node.data.author}</small>}
          </span>
        </button>
        {!compass && <Control icon="Open notebook" label={'Open notebook for ' + node.data.name}
          onClick={() => { locator.locate(node); open(node.id) }}/>}
      </div>)}
    </div>
  </aside>
}
