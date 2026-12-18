import { Handle, Position, NodeToolbar, type EdgeProps, type Node, type NodeProps } from '@xyflow/react'
import type { NeuronRecord } from './storage'
import { createContext, useContext, useLayoutEffect, useRef } from 'react'
import { Control } from './Controls'
import { StateMark } from './Learning'

export type NeuronNode = Node<Omit<NeuronRecord, 'id' | 'position'> & { hasChildren?: boolean }, 'neuron'>
export type Action = { kind: 'add' | 'rename' | 'delete'; id?: string }
export const Actions = createContext<(action: Action | { kind: 'toggle'; id: string } | { kind: 'notebook'; id: string } | { kind: 'learning'; id: string }) => void>(() => {})

export function Branch({ sourceX: x, sourceY: y, targetX: tx, targetY: ty }: EdgeProps) {
  const dx = tx - x, dy = ty - y
  const bend = Math.min(.19, 85 / (Math.hypot(dx, dy) || 1))
  const a = dx * .36 - dy * bend, b = dy * .36 + dx * bend
  return <path className="branch" d={`M${x},${y} C${x+a},${y+b} ${tx-a},${ty-b} ${tx},${ty}`} />
}

function KeepVisible({id}:{id:string}) {
  const ref = useRef<HTMLSpanElement>(null)
  useLayoutEffect(()=>{
    const bar = ref.current!.parentElement!
    function place() {
      const box = bar.getBoundingClientRect()
      const x = box.left - (parseFloat(bar.style.getPropertyValue('--dx')) || 0)
      const y = box.top - (parseFloat(bar.style.getPropertyValue('--dy')) || 0)
      const dx = Math.max(8,Math.min(innerWidth-box.width-8,x))-x
      const limit = innerHeight-box.height-110
      const top = y>limit ? document.querySelector('.react-flow__node[data-id="'+CSS.escape(id)+'"]')?.getBoundingClientRect().top : undefined
      const dy = Math.max(8,Math.min(limit,top===undefined ? y : top-box.height-12))-y
      for(const [name,value] of [['--dx',dx],['--dy',dy]] as const) {
        const px = Math.round(value)+'px'
        if(bar.style.getPropertyValue(name)!==px) bar.style.setProperty(name,px)
      }
    }
    const observer = new MutationObserver(place)
    observer.observe(bar,{attributes:true,attributeFilter:['style']})
    const resize = new ResizeObserver(place)
    resize.observe(bar)
    window.addEventListener('resize',place)
    place()
    return ()=>{observer.disconnect();resize.disconnect();window.removeEventListener('resize',place)}
  },[id])
  return <span ref={ref} hidden/>
}

export function Neuron({ id, data, selected }: NodeProps<NeuronNode>) {
  const act = useContext(Actions)
  const rename = () => act({ kind: 'rename', id })
  const open = () => act({ kind: 'notebook', id })
  const flip = id.charCodeAt(0) % 2 === 0
  const root = data.type === 'root'
  return <>
    <div className={root ? 'body' : 'body child'} data-state={data.learningState ?? 'unspecified'} onDoubleClick={open}>
      {root ? <svg viewBox="0 0 200 136" preserveAspectRatio="none" aria-hidden="true">
        <g transform={flip ? 'translate(200 0) scale(-1 1)' : undefined}>
          <path className="soma" d="M-32 35C15 47 21 9 66 10C91 11 101 13 113-19C106 15 145 3 167 26C179 39 185 44 226 22C188 47 191 54 190 70C189 93 166 102 205 130C161 104 158 123 122 124C97 125 80 110 56 157C73 117 49 132 25 107C13 95 7 84-30 100C15 76 25 51-32 35Z"/>
          <path d="M-32 35l-22-14m22 14-24 3M113-19l15-19m-15 19-5-16M226 22l18-3m-18 3 10-20M205 130l24 5m-24-5 11 19M56 157l-18 11m18-11-1 17M-30 100l-21 3m21-3-15 17"/>
        </g>
      </svg> : <svg viewBox="0 0 170 100" preserveAspectRatio="none" aria-hidden="true">
        <g transform={flip ? 'translate(170 0) scale(-1 1)' : undefined}>
          <path className="soma" d="M-16 32C20 40 19 6 67 7C107 9 125 -2 145 24Q157 39 187 30Q158 42 160 59C158 87 126 94 91 91Q51 87 31 107Q34 93 21 82Q6 69 11 51Q13 40 -16 32Z"/>
          <path d="M-16 32l-9-7m9 7-10 1M187 30l10-8m-10 8 9 2M31 107l-9 5"/>
        </g>
      </svg>}
      <span dir="auto">{data.name}</span>
      {data.type === 'book' && <small dir="auto">{data.author}</small>}
      {data.learningState && data.learningState !== 'unspecified' && <StateMark state={data.learningState}/>}
      {data.hasChildren && data.collapsed && <i className="fold" aria-label="Collapsed">···</i>}
      <Handle type="source" position={Position.Right} isConnectable={false}/>
      <Handle type="target" position={Position.Left} isConnectable={false}/>
    </div>
    {selected && <NodeToolbar isVisible position={Position.Bottom} offset={12} className="tools context">
      <KeepVisible id={id}/>
      <Control icon="Open notebook" onClick={open}/>
      <Control icon="Learning details" onClick={() => act({kind:'learning', id})}/>
      <Control icon="Rename" onClick={rename}/>
      <Control icon="Delete" onClick={() => act({ kind: 'delete', id })}/>
      {data.hasChildren && <Control icon={data.collapsed ? 'Expand branch' : 'Collapse branch'}
        onClick={() => act({ kind: 'toggle', id })}/>}
      <Control icon="Add neuron" label="Add child" onClick={() => act({ kind: 'add', id })}/>
    </NodeToolbar>}
  </>
}
