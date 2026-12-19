// Local wall time, Sunday = 0. Array order is the user's order within each day.
export type Activity = {
  id:string
  day:number
  title:string
  description?:string
  start?:string
  end?:string
  nodeId?:string
}
export type Rhythm = {version:1; collapsed:boolean; activities:Activity[]}

const time = (v:unknown) => v === undefined || (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v))

export function validateRhythm(value:Rhythm|undefined, nodes:Map<string,unknown>) {
  if (value === undefined) return
  if (!value || value.version !== 1 || typeof value.collapsed !== 'boolean' || !Array.isArray(value.activities) ||
      Object.keys(value).some(k=>!['version','collapsed','activities'].includes(k))) {
    throw Error('Unsupported weekly schedule')
  }
  const ids = new Set<string>()
  for (const a of value.activities) {
    if (!a || Object.keys(a).some(k=>!['id','day','title','description','start','end','nodeId'].includes(k)) ||
        typeof a.id !== 'string' || !a.id.trim() || ids.has(a.id) ||
        !Number.isInteger(a.day) || a.day<0 || a.day>6 ||
        typeof a.title !== 'string' || !a.title.trim() ||
        (a.description !== undefined && typeof a.description !== 'string') ||
        !time(a.start) || !time(a.end) || (a.start && a.end && a.end<=a.start) ||
        (a.nodeId !== undefined && !nodes.has(a.nodeId))) throw Error('Invalid activity or missing linked neuron')
    ids.add(a.id)
  }
}

export function unlinkActivities(value:Rhythm|undefined, removed:(id:string)=>boolean) {
  if (!value) return
  return {...value,activities:value.activities.map(a=>a.nodeId && removed(a.nodeId) ? {...a,nodeId:undefined} : a)}
}
