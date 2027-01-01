import type { CSSProperties } from 'react'

export const hiddenText: CSSProperties = {
  position: 'absolute',
  width: 1,
  height: 1,
  overflow: 'hidden',
  clipPath: 'inset(50%)',
  whiteSpace: 'nowrap',
}

// Make the initial drawing readable without announcing a turn nobody took.
// Keep the same empty status mounted until the first result settles.
export function CanvasResult({ initial, result }: { initial: string; result: string }) {
  return (
    <span style={hiddenText}>
      {!result && initial}
      <span role="status" aria-atomic="true">{result}</span>
    </span>
  )
}
