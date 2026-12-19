import { lazy, Suspense, useSyncExternalStore, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { downloadJSON, learningStates, describe, type Snapshot } from './storage'
import { exportFile } from './backup'
import type { MemorySession } from './session'
import { Update } from './Update'
import { LearningDetails } from './Learning'
import { LearningRhythm } from './LearningRhythm'
import { unlinkActivities } from './rhythm'
import { Locator, useLocator, type Panel } from './Locator'
import { ReactFlow, useNodesState, useReactFlow } from '@xyflow/react'
import { Control, Seed, Wordmark } from './Controls'
import { Account, initialCallback } from './Account'
import { Actions, Branch, Neuron, type Action, type NeuronNode } from './Neuron'
import { Editor } from './Editor'
import { type NeuronRecord, type Details } from './storage'
import { fittedView, indexBranches, place } from './hierarchy'
import { SynapseEditor, Thread, useConnection } from './Synapses'
import type { Synapse } from './storage'

const nodeTypes = { neuron: Neuron }
const Notebook = lazy(() => import('./Notebook'))
const MemoryPanel = lazy(() => import('./MemoryPanel').then(m=>({default:m.MemoryPanel})))
const edgeTypes = { branch: Branch, synapse: Thread }
function makeNode({ id, position, ...data }: NeuronRecord): NeuronNode {
  return { id, type: 'neuron', position, data, ariaLabel: [data.name, data.author].filter(Boolean).join(', ') }
}

const readOnly = { phase:'Recovery required' as const, error:undefined }
const idle = () => readOnly
const noop = () => () => {}

export default function App({initial,session}: {initial:Snapshot; session?:MemorySession}) {
  const status = useSyncExternalStore(session?.subscribe ?? noop, session?.state ?? idle)
  const [memory,setMemory] = useState(false)
  const [account,setAccount] = useState<string | null>(session ? initialCallback : null)
  const [operation,setOperation] = useState('')
  const [deleting,setDeleting] = useState(false)
  const original = useMemo(()=>initial.neurons.map(makeNode),[initial])
  const [nodes, setNodes, onNodesChange] = useNodesState<NeuronNode>(original)
  const [viewport, setViewport] = useState(initial.viewport ?? { x: 0, y: 0, zoom: 1 })
  const failed = status.error
  const [action, edit] = useState<Action | null>(null)
  const [detailsId, setDetailsId] = useState<string>()
  const detailsNode = nodes.find(n => n.id === detailsId)
  const locator = useLocator(nodes)
  const browsing = !!locator.panel
  const [pan, setPan] = useState(false)
  const [synapses, setSynapses] = useState(initial.synapses)
  const [entries, setEntries] = useState(initial.entries)
  const [rhythm,setRhythm] = useState(initial.rhythm)
  const [weekOpen,setWeekOpen] = useState(false)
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
  const names = useMemo(()=>new Map(nodes.map(n => [n.id, n.data.name])),[nodes])
  // Preserve React Flow element identity during drags. Moving one neuron
  // leaves the other nodes and all relationship descriptors unchanged.
  const previous = useRef<{nodes:NeuronNode[];display:NeuronNode[];edges:typeof tree.edges}|undefined>(undefined)
  const {display,edges} = useMemo(()=>{
    const prior = previous.current
    const threads = (synapses ?? []).filter(s => !tree.hidden.has(s.source) && !tree.hidden.has(s.target))
    .map(({ id, source, target }) => ({
      id: 'synapse-' + id, source, target, type: 'synapse', selectable: false,
      focusable: !browsing && !connection.active && !pan, ariaLabel: 'Synapse between ' + names.get(source) + ' and ' + names.get(target)
    }))
    const display = tree.display.map((n,i) => {
      const old = prior?.display[i]
      const className = [n.id === connection.source && 'connection-source', locator.dim(n.id) && 'unrelated',
          n.id === locator.highlight && 'located-node'].filter(Boolean).join(' ')
      const selected = !browsing && n.selected
      if (old && prior?.nodes[i] === nodes[i] && old.selected === selected &&
          old.className === className && old.hidden === n.hidden && old.data.hasChildren === n.data.hasChildren) return old
      return {
        ...n, selected, className,
        ariaLabel: n.ariaLabel + ', ' + learningStates[n.data.learningState ?? 'unspecified'].join(' · '),
      }
    })
    const edges = [...tree.edges, ...threads].map(edge => locator.dim(edge.source) || locator.dim(edge.target) ?
          { ...edge, className: 'unrelated' } : edge)
    const unchanged = prior && edges.length === prior.edges.length && edges.every((e,i)=>{
      const old=prior.edges[i]
      return old.id===e.id && old.source===e.source && old.target===e.target && old.focusable===e.focusable &&
        old.ariaLabel===e.ariaLabel && old.className===('className' in e ? e.className : undefined)
    })
    return {display,edges:unchanged ? prior.edges : edges}
  },[nodes,tree,names,synapses,connection.active,connection.source,browsing,pan,locator.highlight,locator.context,locator.panel])
  useLayoutEffect(()=>{previous.current={nodes,display,edges}},[nodes,display,edges])

  const handler = useRef<React.ContextType<typeof Actions>>(noop)
  const dispatch = useMemo<React.ContextType<typeof Actions>>(()=>request=>handler.current(request),[])
  useLayoutEffect(()=>{ handler.current = request => {
      if (!session || memory || connection.active || browsing) return
      if (request.kind === 'learning') return setDetailsId(request.id)
      if (request.kind === 'notebook') return openNotebook(request.id)
      if (request.kind !== 'toggle') return edit(request)
      setNodes(current => current.map(n => n.id === request.id ?
        { ...n, data: { ...n.data, collapsed: !n.data.collapsed } } : n))
    } })
  const duration = matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 220

  function snapshot() {
    return { viewport, synapses, entries, rhythm, neurons: nodes.map(({ id, position, data }) =>
      ({ id, position, ...data })) }
  }
  useLayoutEffect(() => {
    if (!nodes.some(n => n.dragging)) session?.update(snapshot())
  }, [session, nodes, viewport, synapses, entries, rhythm])
  useLayoutEffect(() => {
    if (!session) return
    function warn(event: BeforeUnloadEvent) {
      if (session?.state().phase === 'Saved locally') return
      event.preventDefault()
      event.returnValue = true
    }
    window.addEventListener('beforeunload', warn)
    return () => window.removeEventListener('beforeunload', warn)
  }, [session])
  const download = async () => {
    const data = snapshot()
    try { await exportFile(data,'SYNAPSE-unsaved') }
    catch { downloadJSON(data,'synapse-unsaved.json') }
  }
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
    if (!browsing || notebook || memory) return
    function escape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        event.preventDefault()
        locator.show()
      }
    }
    window.addEventListener('keydown', escape)
    return () => window.removeEventListener('keydown', escape)
  }, [browsing, notebook, memory, locator])

  function closeEditor(id = target?.id) {
    edit(null)
    requestAnimationFrame(() => {
      const selector = id ? '.react-flow__node[data-id="' + CSS.escape(id) + '"]' : '.dock [aria-label="Add neuron"]'
      document.querySelector<HTMLElement>(selector)?.focus({ preventScroll: true })
    })
  }

  async function commit(details: Details) {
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
      if (!session || deleting) return
      const next = snapshot()
      next.neurons = next.neurons.filter(n => !removed(n.id))
      next.synapses = synapses?.filter(s => !attached(s))
      next.entries = entries?.filter(e => !removed(e.nodeId))
      next.rhythm = unlinkActivities(rhythm,removed)
      setDeleting(true)
      setOperation('')
      try {
        await session.replace(next)
        setNodes(nodes.filter(n => !removed(n.id)))
        setSynapses(next.synapses)
        setEntries(next.entries)
        setRhythm(next.rhythm)
        closeEditor('')
      } catch (e) { setOperation(describe(e)) }
      finally { setDeleting(false) }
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
  function jumpToActivity(id:string) {
    const byId = new Map(nodes.map(n=>[n.id,n]))
    const node = byId.get(id)
    if (!node) return
    const ancestors = new Set<string>()
    let parent = node.data.parentId
    while (parent) {
      ancestors.add(parent)
      parent = byId.get(parent)?.data.parentId ?? null
    }
    mode('select')
    setNodes(nodes.map(n=>({...n,selected:n.id===id,
      data:ancestors.has(n.id) ? {...n.data,collapsed:false} : n.data})))
    void flow.setCenter(node.position.x,node.position.y,{zoom:1,duration})
  }
  function openThread(id: string) {
    if (!browsing && !pan && !connection.active && id.startsWith('synapse-')) setEditing(id.slice(8))
  }
  const add = () => {
    connection.reset()
    edit({ kind: 'add' })
  }
  return <main data-save={status.phase} className={locator.panel ?? (connection.active ? 'connect' : pan ? 'pan' : 'select')} {...connection.handlers}
    onKeyDownCapture={event => {
      if (!session || memory || notebook || action || link || detailsNode || connection.active || browsing) return
      const id = (event.target as HTMLElement).closest('.react-flow__node')?.getAttribute('data-id')
      if (id && (event.key === 'Enter' || event.key.toLowerCase() === 'l')) {
        event.preventDefault()
        event.stopPropagation()
        if (event.key === 'Enter') openNotebook(id)
        else setDetailsId(id)
      }
    }}
    onKeyDown={event => {
    if (!session || memory || browsing || detailsNode || notebook || action || link || event.target instanceof HTMLButtonElement) return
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
    <Actions.Provider value={dispatch}>
      <ReactFlow<NeuronNode> nodes={display} edges={edges} edgeTypes={edgeTypes} edgesReconnectable={false}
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
        nodesConnectable={false} nodesDraggable={!browsing && !pan && !!session && !connection.active}
        elementsSelectable={!browsing && !pan && !!session && !connection.active}
        panOnDrag zoomOnDoubleClick={false} deleteKeyCode={null} multiSelectionKeyCode={null}
        selectionKeyCode={null} proOptions={{ hideAttribution: true }}>
        {connection.line}
      </ReactFlow>
    </Actions.Provider>
    <Wordmark/>
    {session && !browsing && !connection.active && !notebook && !detailsNode &&
      <LearningRhythm value={rhythm} change={setRhythm} names={names} jump={jumpToActivity} error={failed}
        editing={weekOpen} edit={setWeekOpen}/>}
    {!browsing && !!session && !nodes.length && <Seed add={add}/>}
    {browsing && <Locator key={locator.panel} locator={locator} nodes={nodes} close={() => browse()} open={openNotebook}/>}
    {connection.active && <div className="connect-hint" role="status">{connection.hint}
      <button aria-label="Cancel connection" onClick={() => connection.reset()}>×</button>
    </div>}
    <div className="tools dock" role="group" aria-label="Canvas tools">
      <Control icon="Select" pressed={!browsing && !pan && !connection.active} onClick={() => mode('select')}/>
      <Control icon="Pan" pressed={pan} onClick={() => mode('pan')}/>
      <i/>
      {!!session && !browsing && <Control icon="Add neuron" onClick={add}/>}
      {!!session && !browsing && <Control icon="Connect neurons" pressed={connection.active}
        onClick={() => mode(connection.active ? 'select' : 'connect')}/>}
      {!!session && <Control icon="Where am I?" label="Where am I? · أين أنا؟"
        pressed={locator.panel === 'compass'} onClick={() => browse('compass')}/>}
      {!!session && <Control icon="Search nodes" pressed={locator.panel === 'search'} onClick={() => browse('search')}/>}
      <Control icon="Fit view" onClick={() => locator.panel === 'compass' ? locator.fitActive() : flow.setViewport(nodes.length ?
        fittedView(tree.display, innerWidth, innerHeight) : { x: 0, y: 0, zoom: 1 }, { duration })}/>
      {session && <Control icon="Knowledge Memory" onClick={() => {connection.reset(); setMemory(true)}}/>}
      {session && <Control icon="Account" onClick={()=>{connection.reset(); setAccount('')}}/>}
    </div>
    {session && account !== null && <Account memory={session} callback={account} close={()=>setAccount(null)}/>}
    {session && memory && <Suspense fallback={<span role="status">Opening memory…</span>}>
      <MemoryPanel session={session} emergency={download} close={()=>setMemory(false)}/>
    </Suspense>}
    {session && import.meta.env.PROD && <Update session={session}
      idle={!weekOpen && account===null && !memory && !notebook && !action && !link && !detailsNode && !browsing && !connection.active && !failed && !nodes.some(n=>n.dragging)}/>}
    {session && !notebook && !memory && !detailsNode && !failed &&
      <span role="status" className="local-state" data-phase={status.phase}>{status.phase}</span>}
    {failed && session && !notebook && !memory && !detailsNode && <div role="alert" className="recovery">
      {status.phase}. {failed}. Changes are unsaved. Keep this tab open.
      <div><button onClick={session.retry}>Retry saving</button>
        <button onClick={download}>Download unsaved copy</button></div>
    </div>}
    {detailsNode && <LearningDetails phase={status.phase} data={detailsNode.data} error={failed}
      change={value => setNodes(current => current.map(n => n.id === detailsId ?
        { ...n, data: { ...n.data, ...value } } : n))}
      close={() => { setDetailsId(undefined); closeEditor(detailsNode.id) }}/>}
    {action && <Editor busy={deleting} error={operation} kind={action.kind} data={target?.data} count={subtree.size}
      entries={entries?.filter(e => removed(e.nodeId)).length ?? 0}
      connections={links.filter(attached).length} close={() => { if (!deleting) {setOperation(''); closeEditor()} }} commit={commit}/>}
    {notebook && <Suspense fallback={null}>
      <Notebook node={notebook} entries={entries ?? []} update={setEntries} error={failed} phase={status.phase} retry={session!.retry}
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
