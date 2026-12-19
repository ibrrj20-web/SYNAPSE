const paths = {
  Account: 'M16 8a4 4 0 1 1-8 0 4 4 0 1 1 8 0M4.5 20a7.5 6 0 0 1 15 0',
  'Knowledge Memory': 'M9 4l1-2h4l1 2 2 1 2-.3 2 3.5-1.4 1.6v4.4l1.4 1.6-2 3.5-2-.3-2 1-1 2h-4l-1-2-2-1-2 .3-2-3.5 1.4-1.6V9.8L3 8.2l2-3.5L7 5zM15.5 12a3.5 3.5 0 1 1-7 0 3.5 3.5 0 0 1 7 0',
  'Learning details': 'M5 21V4m0 1c5-5 9 4 15-1v10c-6 5-10-4-15 1',
  'Where am I?': 'M22 12a10 10 0 1 1-20 0 10 10 0 0 1 20 0ZM16.8 7.2l-3 6.6-6.6 3 3-6.6z',
  'Search nodes': 'M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0Zm-2 5 6 6',
  'Open notebook': 'M6 3h13v18H6q-2 0-2-2V5q0-2 2-2ZM8 3v18m3-13h5m-5 4h4',
  'Copy entry': 'M8 8h12v13H8zM4 16V3h12',
  'Move up': 'M12 20V4m-7 7 7-7 7 7',
  'Move down': 'M12 4v16m-7-7 7 7 7-7',
  'Connect neurons': 'M7 15C12 15 12 9 17 9M7 16a2.8 2.8 0 1 1-5.6 0 2.8 2.8 0 0 1 5.6 0M22.6 8A2.8 2.8 0 1 1 17 8a2.8 2.8 0 0 1 5.6 0',
  'Collapse branch': 'M5 7l7 6 7-6M5 17h14',
  'Expand branch': 'M5 5l7 6 7-6M5 13l7 6 7-6',
  Select: 'M4 3l16 7-7 2.6L10 20z',
  Pan: 'M7 12V6a1.6 1.6 0 0 1 3.2 0v5-7.4a1.6 1.6 0 0 1 3.2 0V11 5a1.6 1.6 0 0 1 3.2 0v7-4a1.6 1.6 0 0 1 3.2 0v6c0 5-3 7.5-7 7.5-3 0-4.5-1-6-3L3 13a1.8 1.8 0 0 1 2.6-2.4L7 12Z',
  'Add neuron': 'M12 4v16M4 12h16',
  'Fit view': 'M4 9V5q0-1 1-1h4m6 0h4q1 0 1 1v4m0 6v4q0 1-1 1h-4m-6 0H5q-1 0-1-1v-4',
  Rename: 'M4 20l1-5L17 3q1-1 2 0l2 2q1 1 0 2L9 19zM15 5l4 4',
  Delete: 'M4 6h16M9 6V3h6v3M6 6l1 15h10l1-15M10 10v7m4-7v7',
}

export function Control({ icon, onClick, pressed, label = icon }: {
  icon: keyof typeof paths; onClick: () => void; pressed?: boolean; label?: string
}) {
  return <button type="button" aria-label={label} title={label} aria-pressed={pressed} onClick={onClick}>
    <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none"
      stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
      <path d={paths[icon]} />
    </svg>
  </button>
}

export function Wordmark() {
  return <div className="wordmark">
    <svg width="32" height="32" viewBox="-16 -16 32 32" aria-hidden="true">
      <path fill="currentColor" d="M-14-7Q-2-2-5-14Q0-3 6-10Q2-1 14-4Q3 1 10 8Q0 2-1 14Q-3 3-13 7Q-3 0-14-7"/>
      {[[ -13,-7],[-5,-13],[6,-10],[13,-4],[10,8],[-1,13],[-12,7]].map(([x,y]) =>
        <circle key={x} cx={x} cy={y} r="1.6" fill="currentColor"/>)}
    </svg>
    <span lang="ar" dir="rtl">عصب</span>
  </div>
}

export function Seed({ add }: { add: () => void }) {
  return <div className="seed">
    <svg viewBox="-160 -145 320 290" aria-hidden="true" fill="none" stroke="currentColor" strokeLinecap="round">
      <g strokeWidth="1.2">
        <path d="M-22-26C-52-49-42-77-77-90L-97-103M-56-74Q-61-85-58-104L-62-121M-74-89Q-86-90-105-86"/>
        <path d="M13-32C19-57 44-58 53-79S74-94 81-114M50-74Q62-86 84-82L103-89"/>
        <path d="M34-3C66-8 67-26 99-20S131-20 147-26M88-21Q104-23 113-42M114-18L130-8"/>
        <path d="M22 26C39 54 66 40 79 70S103 85 117 102M74 61Q85 67 108 64M87 83L90 108"/>
        <path d="M-12 32C-26 61-18 75-42 94L-58 118M-29 80Q-31 99-22 115M-39 91Q-48 98-72 99"/>
        <path d="M-34 6C-75 9-61 30-103 32L-143 48M-85 29Q-101 31-119 17L-139 14M-109 34L-123 55"/>
      </g>
      <path fill="currentColor" stroke="none" d="M-28-17Q-26-25-45-55Q-25-26-13-31M4-33Q14-34 27-54Q15-34 21-26M32-11Q35-4 65-14Q33-1 32 6M28 18Q24 28 54 46Q24 32 16 31M-4 33Q-14 34-22 64Q-16 31-23 26M-33 0Q-33 6-69 21Q-37 10-30 16"/>
      {[[ -97,-103],[-58,-104],[81,-114],[103,-89],[147,-26],[113,-42],[117,102],[108,64],[-58,118],[-72,99],[-143,48],[-119,17]].map(([x,y]) =>
        <circle key={x + ',' + y} cx={x} cy={y} r="2" fill="currentColor" stroke="none"/>)}
    </svg>
    <Control icon="Add neuron" onClick={add}/>
  </div>
}
