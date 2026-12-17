import { useEffect, useMemo, useRef, useState } from 'react'
import { ReactFlow, useNodesState, useReactFlow } from '@xyflow/react'
import { Control, Seed, Wordmark } from './Controls'
import { Actions, Branch, Neuron, type Action, type NeuronNode } from './Neuron'
import { Editor } from './Editor'
import { downloadOriginals, loadCanvas, previewLegacy, saveCanvas, type NeuronRecord, type Details } from './storage'
import { fittedView, indexBranches, place } from './hierarchy'

const nodeTypes = { neuron: Neuron }
const edgeTypes = { branch: Branch }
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
  const [pan, setPan] = useState(false)
  const flow = useReactFlow<NeuronNode>()
  const target = nodes.find(n => n.id === action?.id)
  const tree = useMemo(() => indexBranches(nodes), [nodes])
  const subtree = target && action?.kind === 'delete' ? tree.descendants([target.id]) : new Set<string>()
  const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220

  useEffect(() => {
    if (initial.failed || !expected.current || nodes.some(n => n.dragging)) return
    setFailed(saveCanvas({ viewport, neurons: nodes.map(({ id, position, data }) =>
      ({ id, position, ...data })) }, expected.current))
  }, [initial, nodes, viewport])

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
      setNodes(nodes.filter(n => n !== target && !subtree.has(n.id)))
      closeEditor('')
    } else {
      setNodes(nodes.map(n => n === target ? { ...n, ...makeNode({ id: n.id, position: n.position, ...n.data, ...details }) } : n))
      closeEditor()
    }
  }

  const add = () => edit({ kind: 'add' })
  return <main className={pan ? 'pan' : 'select'} onKeyDown={event => {
    if (initial.failed || action || event.target instanceof HTMLButtonElement) return
    const focused = (event.target as HTMLElement).closest('.react-flow__node')
    const id = focused?.getAttribute('data-id') ?? nodes.find(n => n.selected)?.id
    if (!id) return
    if (event.key === 'F2' || (focused && event.key === 'Enter')) edit({ kind: 'rename', id })
    if (['Backspace', 'Delete'].includes(event.key)) edit({ kind: 'delete', id })
  }}>
    <Actions.Provider value={request => {
      if (initial.failed) return
      if (request.kind !== 'toggle') return edit(request)
      setNodes(current => current.map(n => n.id === request.id ?
        { ...n, data: { ...n.data, collapsed: !n.data.collapsed } } : n))
    }}>
      <ReactFlow<NeuronNode> nodes={tree.display} edges={tree.edges} edgeTypes={edgeTypes} edgesReconnectable={false}
        nodeTypes={nodeTypes} nodeOrigin={[0.5, 0.5]}
        onNodesChange={onNodesChange} defaultViewport={viewport}
        onMoveEnd={(_, next) => setViewport(next)} minZoom={0.05} maxZoom={3}
        nodesConnectable={false} nodesDraggable={!pan && !initial.failed} elementsSelectable={!pan && !initial.failed}
        panOnDrag zoomOnDoubleClick={false} deleteKeyCode={null} multiSelectionKeyCode={null}
        selectionKeyCode={null} proOptions={{ hideAttribution: true }} />
    </Actions.Provider>
    <Wordmark/>
    {!initial.failed && !nodes.length && <Seed add={add}/>}
    <div className="tools dock" role="group" aria-label="Canvas tools">
      <Control icon="Select" pressed={!pan} onClick={() => setPan(false)}/>
      <Control icon="Pan" pressed={pan} onClick={() => setPan(true)}/>
      <i/>
      {!initial.failed && <Control icon="Add neuron" onClick={add}/>}
      <Control icon="Fit view" onClick={() => flow.setViewport(nodes.length ?
        fittedView(tree.display, innerWidth, innerHeight) : { x: 0, y: 0, zoom: 1 }, { duration })}/>
    </div>
    {failed && <div role="alert" className="recovery">
      {failed}. {initial.failed ? 'Saving is disabled to protect the original data.' : 'Changes are unsaved.'}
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
    {action && <Editor kind={action.kind} data={target?.data} count={subtree.size} close={() => closeEditor()} commit={commit}/>}
  </main>
}
