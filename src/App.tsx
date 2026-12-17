import { lazy, Suspense, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { downloadJSON, learningStates } from './storage'
import { LearningDetails } from './Learning'
import { Locator, useLocator, type Panel } from './Locator'
import { ReactFlow, useNodesState, useReactFlow } from '@xyflow/react'
import { Control, Seed, Wordmark } from './Controls'
import { Actions, Branch, Neuron, type Action, type NeuronNode } from './Neuron'
import { Editor } from './Editor'
import { downloadOriginals, loadCanvas, previewLegacy, saveCanvas, type NeuronRecord, type Details } from './storage'
import { fittedView, indexBranches, place } from './hierarchy'
import { SynapseEditor, Thread, useConnection } from './Synapses'
import type { Synapse } from './storage'

const nodeTypes = { neuron: Neuron }
const Notebook = lazy(() => import('./Notebook'))
const edgeTypes = { branch: Branch, synapse: Thread }
function makeNode({ id, position, ...data }: NeuronRecord): NeuronNode {
  return { id, type: 'neuron', position, data, ariaLabel: [data.name, data.author].filter(Boolean).join(', ') }
}

export default function App() {
  const [initial] = useState(loadCanvas)
  const expected = useRef(initial.originals && { ...initial.originals })
  const preview = useMemo(() => initial.failed && initial.originals?.v1 ?
    previewLegacy(initial.originals.v1) : undefined, [initial])
  const [nodes, setNodes, onNodesChange] = useNodesState<NeuronNode>(initial.neurons.map(makeNode))
  const [viewport, setViewport] = useState(initial.viewport ?? { x: 0, y: 0, zoom: 1 })
  const [failed, setFailed] = useState(initial.failed)
  const [action, edit] = useState<Action | null>(null)
  const [detailsId, setDetailsId] = useState<string>()
  const detailsNode = nodes.find(n => n.id === detailsId)
  const locator = useLocator(nodes)
  const browsing = !!locator.panel
  const [pan, setPan] = useState(false)
  const [synapses, setSynapses] = useState(initial.synapses)
  const [entries, setEntries] = useState(initial.entries)
  const [notebookId, setNotebookId] = useState<string>()
  const restoreFocus = useRef<string | undefined>(undefined)
  const notebook = nodes.find(n => n.id === notebookId)
  const [editing, setEditing] = useState<string>()
  const links = synapses ?? []
  const link = links.find(s => s.id === editing)
  const connection = useConnection(nodes, links, s => setSynapses([...links, s]))
  const flow = useReactFlow<NeuronNode>()
  const target = nodes.find(n => n.id === action?.id)
  const tree = useMemo(() => indexBranches(nodes, locator.context), [nodes, locator.context])
  const subtree = target && action?.kind === 'delete' ? tree.descendants([target.id]) : new Set<string>()
  const removed = (id: string) => id === target?.id || subtree.has(id)
  const attached = (s: Synapse) => removed(s.source) || removed(s.target)
  const names = new Map(nodes.map(n => [n.id, n.data.name]))
  const threads = links.filter(s => !tree.hidden.has(s.source) && !tree.hidden.has(s.target))
    .map(({ id, source, target }) => ({
      id: 'synapse-' + id, source, target, type: 'synapse', selectable: false,
      focusable: !browsing && !connection.active && !pan, ariaLabel: 'Synapse between ' + names.get(source) + ' and ' + names.get(target)
    }))
  const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220

  function snapshot() {
    return { viewport, synapses, entries, neurons: nodes.map(({ id, position, data }) =>
      ({ id, position, ...data })) }
  }
  function persist() {
    if (initial.failed || !expected.current || nodes.some(n => n.dragging)) return
    setFailed(saveCanvas(snapshot(), expected.current))
  }
  // Save on each committed change, including edits without blur or navigation.
  useLayoutEffect(persist, [initial, nodes, viewport, synapses, entries])
  useLayoutEffect(() => {
    if (!failed || initial.failed) return
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [failed, initial])
  const download = () => downloadJSON(snapshot(), 'synapse-unsaved.json')
  useLayoutEffect(() => {
    if (!notebookId && restoreFocus.current) {
      const id = restoreFocus.current
      restoreFocus.current = undefined
      document.querySelector<HTMLElement>('.react-flow__node[data-id="' + CSS.escape(id) + '"]')
        ?.focus({ preventScroll: true })
    }
  }, [notebookId])
  function openNotebook(id: string) {
    if (!browsing) {
      restoreFocus.current = id
      setNodes(current => current.map(n => ({ ...n, selected: n.id === id })))
    }
    setNotebookId(id)
  }

  function browse(panel?: Panel) {
    connection.reset()
    setPan(false)
    locator.show(panel)
  }
  useEffect(() => {
    if (!browsing || notebook) return
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        locator.show()
      }
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [browsing, notebook, locator])

  function closeEditor(id = target?.id) {
    edit(null)
    requestAnimationFrame(() => {
      const selector = id ? '.react-flow__node[data-id="' + CSS.escape(id) + '"]' : '.dock [aria-label="Add neuron"]'
      document.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true })
    })
  }

  function commit(details: Details) {
    if (action?.kind === 'add') {
      const center = flow.screenToFlowPosition({ x: innerWidth / 2, y: innerHeight / 2 })
      const position = place(target?.position ?? center, nodes, details)
      const node = makeNode({ id: crypto.randomUUID(), ...details, position, parentId: target?.id ?? null, collapsed: false })
      setNodes([...nodes.map(n => ({ ...n, selected: false, data: n === target ? { ...n.data, collapsed: false } : n.data })), { ...node, selected: true }])
      closeEditor(node.id)
      const screen = flow.flowToScreenPosition(position)
      if (screen.x < 130 || screen.x > innerWidth - 130 || screen.y < 120 || screen.y > innerHeight - 220) {
        void flow.setCenter(position.x, position.y, { zoom: flow.getZoom(), duration })
      }
    } else if (action?.kind === 'delete') {
      setNodes(nodes.filter(n => !removed(n.id)))
      setSynapses(synapses?.filter(s => !attached(s)))
      setEntries(entries?.filter(e => !removed(e.nodeId)))
      closeEditor('')
    } else {
      setNodes(nodes.map(n => n === target ? { ...n, ...makeNode({ id: n.id, position: n.position, ...n.data, ...details }) } : n))
      closeEditor()
    }
  }

  function mode(next: 'select' | 'pan' | 'connect') {
    if (browsing) locator.show()
    setPan(next === 'pan')
    connection.reset(next === 'connect')
    if (next === 'connect') setNodes(nodes.map(n => ({ ...n, selected: false })))
  }
  function openThread(id: string) {
    if (!browsing && !pan && !connection.active && id.startsWith('synapse-')) setEditing(id.slice(8))
  }
  const add = () => {
    connection.reset()
    edit({ kind: 'add' })
  }
  return <main className={locator.panel ?? (connection.active ? 'connect' : pan ? 'pan' : 'select')} {...connection.handlers}
    onKeyDownCapture={event => {
      if (initial.failed || notebook || action || link || detailsNode || connection.active || browsing) return
      const id = (event.target as HTMLElement).closest('.react-flow__node')?.getAttribute('data-id')
      if (id && (event.key === 'Enter' || event.key.toLowerCase() === 'l')) {
        event.preventDefault()
        event.stopPropagation()
        if (event.key === 'Enter') openNotebook(id)
        else setDetailsId(id)
      }
    }}
    onKeyDown={event => {
    if (initial.failed || browsing || detailsNode || notebook || action || link || event.target instanceof HTMLButtonElement) return
    const focused = (event.target as HTMLElement).closest('.react-flow__node')
    const edge = (event.target as HTMLElement).closest('.react-flow__edge')
    if (connection.active || edge) {
      if (event.key === 'Enter' || event.key === ' ') {
        if (focused) connection.choose(focused.getAttribute('data-id')!)
        if (edge) openThread(edge.getAttribute('data-id')!)
      }
      return
    }
    const id = focused?.getAttribute('data-id') ?? nodes.find(n => n.selected)?.id
    if (!id) return
    if (event.key === 'F2') edit({ kind: 'rename', id })
    if (['Backspace', 'Delete'].includes(event.key)) edit({ kind: 'delete', id })
  }}>
    <Actions.Provider value={request => {
      if (initial.failed || connection.active || browsing) return
      if (request.kind === 'learning') return setDetailsId(request.id)
      if (request.kind === 'notebook') return openNotebook(request.id)
      if (request.kind !== 'toggle') return edit(request)
      setNodes(current => current.map(n => n.id === request.id ?
        { ...n, data: { ...n.data, collapsed: !n.data.collapsed } } : n))
    }}>
      <ReactFlow<NeuronNode> nodes={tree.display.map(n => ({
        ...n, selected: !browsing && n.selected,
        ariaLabel: n.ariaLabel + ', ' + learningStates[n.data.learningState ?? 'unspecified'].join(' · '),
        className: [n.id === connection.source && 'connection-source', locator.dim(n.id) && 'unrelated',
          n.id === locator.highlight && 'located-node'].filter(Boolean).join(' ')
      }))}
        edges={[...tree.edges, ...threads].map(edge => locator.dim(edge.source) || locator.dim(edge.target) ?
          { ...edge, className: 'unrelated' } : edge)} edgeTypes={edgeTypes} edgesReconnectable={false}
        elevateEdgesOnSelect={false}
        onEdgeClick={(_, edge) => openThread(edge.id)}
        nodeTypes={nodeTypes} nodeOrigin={[0.5, 0.5]}
        onNodesChange={changes => {
          // Newly revealed nodes need measuring, but navigation must never edit the graph.
          if (browsing) for (const n of nodes) {
            for (const c of [...changes.getForElement(n.id)]) {
              if (c.type !== 'dimensions') changes.remove(c)
            }
          }
          onNodesChange(changes)
        }}
        defaultViewport={viewport}
        onMoveEnd={(_, next) => { if (!locator.origin.current && !browsing) setViewport(next) }}
        minZoom={0.05} maxZoom={3}
        nodesConnectable={false} nodesDraggable={!browsing && !pan && !initial.failed && !connection.active}
        elementsSelectable={!browsing && !pan && !initial.failed && !connection.active}
        panOnDrag zoomOnDoubleClick={false} deleteKeyCode={null} multiSelectionKeyCode={null}
        selectionKeyCode={null} proOptions={{ hideAttribution: true }}>
        {connection.line}
      </ReactFlow>
    </Actions.Provider>
    <Wordmark/>
    {!browsing && !initial.failed && !nodes.length && <Seed add={add}/>}
    {browsing && <Locator key={locator.panel} locator={locator} nodes={nodes} close={() => browse()} open={openNotebook}/>}
    {connection.active && <div className="connect-hint" role="status">{connection.hint}
      <button aria-label="Cancel connection" onClick={() => connection.reset()}>×</button>
    </div>}
    <div className="tools dock" role="group" aria-label="Canvas tools">
      <Control icon="Select" pressed={!browsing && !pan && !connection.active} onClick={() => mode('select')}/>
      <Control icon="Pan" pressed={pan} onClick={() => mode('pan')}/>
      <i/>
      {!initial.failed && !browsing && <Control icon="Add neuron" onClick={add}/>}
      {!initial.failed && !browsing && <Control icon="Connect neurons" pressed={connection.active}
        onClick={() => mode(connection.active ? 'select' : 'connect')}/>}
      {!initial.failed && <Control icon="Where am I?" label="Where am I? · أين أنا؟"
        pressed={locator.panel === 'compass'} onClick={() => browse('compass')}/>}
      {!initial.failed && <Control icon="Search nodes" pressed={locator.panel === 'search'} onClick={() => browse('search')}/>}
      <Control icon="Fit view" onClick={() => locator.panel === 'compass' ? locator.fitActive() : flow.setViewport(nodes.length ?
        fittedView(tree.display, innerWidth, innerHeight) : { x: 0, y: 0, zoom: 1 }, { duration })}/>
    </div>
    {failed && !notebook && !detailsNode && <div role="alert" className="recovery">
      {failed}. {initial.failed ? 'Saving is disabled to protect the original data.' : 'Changes are unsaved.'}
      {!initial.failed && <div><button onClick={persist}>Retry saving</button>
        <button onClick={download}>Download unsaved copy</button></div>}
      {initial.failed && <div>
        {initial.originals && <button onClick={() => downloadOriginals(initial.originals!)}>Download originals</button>}
        {preview && <button onClick={() => {
          const roots = preview.neurons.map(makeNode)
          setNodes(roots)
          if (roots.length) void flow.setViewport(fittedView(roots, innerWidth, innerHeight))
        }}>Preview Phase 1 read-only</button>}
        <button onClick={() => location.reload()}>Retry</button>
      </div>}
    </div>}
    {detailsNode && <LearningDetails data={detailsNode.data} error={failed}
      change={value => setNodes(current => current.map(n => n.id === detailsId ?
        { ...n, data: { ...n.data, ...value } } : n))}
      close={() => { setDetailsId(undefined); closeEditor(detailsNode.id) }}/>}
    {action && <Editor kind={action.kind} data={target?.data} count={subtree.size}
      entries={entries?.filter(e => removed(e.nodeId)).length ?? 0}
      connections={links.filter(attached).length} close={() => closeEditor()} commit={commit}/>}
    {notebook && <Suspense fallback={null}>
      <Notebook node={notebook} entries={entries ?? []} update={setEntries} error={failed} retry={persist}
        download={download} close={() => setNotebookId(undefined)}/>
    </Suspense>}
    {link && <SynapseEditor link={link} from={names.get(link.source)!} to={names.get(link.target)!}
      close={() => setEditing(undefined)}
      save={text => {
        setSynapses(links.map(s => s === link ? { ...s, explanation: text || undefined } : s))
        setEditing(undefined)
      }}
      remove={() => {
        setSynapses(links.filter(s => s !== link))
        setEditing(undefined)
      }}/>}
  </main>
}
