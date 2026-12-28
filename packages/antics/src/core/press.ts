/** A Control-click on macOS opens the context menu even when the button is 0. */
export function isPrimaryPress(e: Pick<PointerEvent, 'button' | 'ctrlKey' | 'pointerType'>): boolean {
  return e.button === 0 && !(e.ctrlKey && e.pointerType === 'mouse' && navigator.platform.startsWith('Mac'))
}
