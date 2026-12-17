import { useEffect, useState } from 'react'
import { ReactFlow, useNodesState, useReactFlow } from '@xyflow/react'
import { Control, Seed, Wordmark } from './Controls'
import { Actions, Neuron, type Action, type NeuronNode } from './Neuron'
import { Editor } from './Editor'
import { loadCanvas, saveCanvas, type NeuronRecord, type Point } from './storage'

const nodeTypes = { neuron: Neuron }
function makeNode({ id, name, position }: NeuronRecord): NeuronNode {
  return { id, type: 'neuron', position, data: { name }, ariaLabel: name }
}

// Search outward from the requested location without moving existing neurons.
function place(origin: Point, nodes: NeuronNode[]) {
  for (let radius = 0; ; radius++) {
    for (let i = 0; i < Math.max(1, radius * 8); i++) {
      const angle = i * Math.PI / (4 * radius || 1)
      const x = origin.x + Math.cos(angle) * radius * 320
      const y = origin.y + Math.sin(angle) * radius * 230
      if (nodes.every(n => Math.abs(n.position.x - x) >= 300 ||
        Math.abs(n.position.y - y) >= (n.measured?.height ?? 136) / 2 + 150)) return { x, y }
    }
  }
}

export default function App() {
  const [initial] = useState(loadCanvas)
  const [nodes, setNodes, onNodesChange] = useNodesState<NeuronNode>(initial.neurons.map(makeNode))
  const [viewport, setViewport] = useState(initial.viewport ?? { x: 0, y: 0, zoom: 1 })
  const [failed, setFailed] = useState(initial.failed)
  const [action, edit] = useState<Action | null>(null)
  const [pan, setPan] = useState(false)
  const flow = useReactFlow<NeuronNode>()
  const target = nodes.find(n => n.id === action?.id)
  const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220

  useEffect(() => {
    if (initial.failed || nodes.some(n => n.dragging)) return
    setFailed(!saveCanvas({ viewport, neurons: nodes.map(({ id, position, data }) =>
      ({ id, position, name: data.name })) }))
  }, [initial, nodes, viewport])

  function closeEditor(id = target?.id) {
    edit(null)
    requestAnimationFrame(() => {
      const selector = id ? '.react-flow__node[data-id="' + CSS.escape(id) + '"]' : '.dock [aria-label="Add neuron"]'
      document.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true })
    })
  }

  function commit(name: string) {
    if (action?.kind === 'add') {
      const center = flow.screenToFlowPosition({ x: innerWidth / 2, y: innerHeight / 2 })
      const position = place(target?.position ?? center, nodes)
      const node = makeNode({ id: crypto.randomUUID(), name, position })
      setNodes([...nodes.map(n => ({ ...n, selected: false })), { ...node, selected: true }])
      closeEditor(node.id)
      const screen = flow.flowToScreenPosition(position)
      if (screen.x < 130 || screen.x > innerWidth - 130 || screen.y < 120 || screen.y > innerHeight - 220) {
        void flow.setCenter(position.x, position.y, { zoom: flow.getZoom(), duration })
      }
    } else if (action?.kind === 'delete') {
      setNodes(nodes.filter(n => n !== target))
      closeEditor('')
    } else {
      setNodes(nodes.map(n => n === target ? { ...n, data: { name }, ariaLabel: name } : n))
      closeEditor()
    }
  }

  const add = () => edit({ kind: 'add' })
  return <main className={pan ? 'pan' : 'select'} onKeyDown={event => {
    if (action || event.target instanceof HTMLButtonElement) return
    const focused = (event.target as HTMLElement).closest('.react-flow__node')
    const id = focused?.getAttribute('data-id') ?? nodes.find(n => n.selected)?.id
    if (!id) return
    if (event.key === 'F2' || (focused && event.key === 'Enter')) edit({ kind: 'rename', id })
    if (['Backspace', 'Delete'].includes(event.key)) edit({ kind: 'delete', id })
  }}>
    <Actions.Provider value={edit}>
      <ReactFlow<NeuronNode> nodes={nodes} nodeTypes={nodeTypes} nodeOrigin={[0.5, 0.5]}
        onNodesChange={onNodesChange} defaultViewport={viewport}
        onMoveEnd={(_, next) => setViewport(next)} minZoom={0.05} maxZoom={3}
        nodesConnectable={false} nodesDraggable={!pan} elementsSelectable={!pan}
        panOnDrag zoomOnDoubleClick={false} deleteKeyCode={null} multiSelectionKeyCode={null}
        selectionKeyCode={null} proOptions={{ hideAttribution: true }} />
    </Actions.Provider>
    <Wordmark/>
    {!nodes.length && <Seed add={add}/>}
    <div className="tools dock" role="group" aria-label="Canvas tools">
      <Control icon="Select" pressed={!pan} onClick={() => setPan(false)}/>
      <Control icon="Pan" pressed={pan} onClick={() => setPan(true)}/>
      <i/>
      <Control icon="Add neuron" onClick={add}/>
      <Control icon="Fit view" onClick={() => nodes.length ?
        flow.fitView({ padding: 0.32, maxZoom: 1.2, duration }) :
        flow.setViewport({ x: 0, y: 0, zoom: 1 }, { duration })}/>
    </div>
    {failed && <div role="alert">Local storage unavailable. Changes will be lost on refresh.</div>}
    {action && <Editor kind={action.kind} name={target?.data.name ?? ''} close={() => closeEditor()} commit={commit}/>}
  </main>
}
