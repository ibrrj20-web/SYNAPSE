import { Handle, Position, NodeToolbar, type Node, type NodeProps } from '@xyflow/react'
import { createContext, useContext } from 'react'
import { Control } from './Controls'

export type NeuronNode = Node<{ name: string }, 'neuron'>
export type Action = { kind: 'add' | 'rename' | 'delete'; id?: string }
export const Actions = createContext<(action: Action) => void>(() => {})

export function Neuron({ id, data, selected }: NodeProps<NeuronNode>) {
  const act = useContext(Actions)
  const rename = () => act({ kind: 'rename', id })
  const flip = id.charCodeAt(0) % 2 === 0
  return <>
    <div className="body" onDoubleClick={rename}>
      <svg viewBox="0 0 200 136" preserveAspectRatio="none" aria-hidden="true">
        <g transform={flip ? 'translate(200 0) scale(-1 1)' : undefined}>
          <path className="soma" d="M-32 35C15 47 21 9 66 10C91 11 101 13 113-19C106 15 145 3 167 26C179 39 185 44 226 22C188 47 191 54 190 70C189 93 166 102 205 130C161 104 158 123 122 124C97 125 80 110 56 157C73 117 49 132 25 107C13 95 7 84-30 100C15 76 25 51-32 35Z"/>
          <path d="M-32 35l-22-14m22 14-24 3M113-19l15-19m-15 19-5-16M226 22l18-3m-18 3 10-20M205 130l24 5m-24-5 11 19M56 157l-18 11m18-11-1 17M-30 100l-21 3m21-3-15 17"/>
        </g>
      </svg>
      <span dir="auto">{data.name}</span>
      <Handle type="source" position={Position.Right} isConnectable={false}/>
      <Handle type="target" position={Position.Left} isConnectable={false}/>
    </div>
    <NodeToolbar isVisible={selected} position={Position.Bottom} offset={12} className="tools context">
      <Control icon="Rename" onClick={rename}/>
      <Control icon="Delete" onClick={() => act({ kind: 'delete', id })}/>
      <Control icon="Add neuron" label="Add nearby neuron" onClick={() => act({ kind: 'add', id })}/>
    </NodeToolbar>
  </>
}
