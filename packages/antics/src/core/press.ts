/** A Control-click on macOS opens the context menu even when the button is 0. */
export function isPrimaryPress(e: Pick<MouseEvent, 'button' | 'ctrlKey'> & Partial<Pick<PointerEvent, 'pointerType'>>): boolean {
  return e.button === 0 && !(e.ctrlKey && (e.pointerType === undefined || e.pointerType === 'mouse') && navigator.platform.startsWith('Mac'))
}
