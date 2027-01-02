import type { EditorView } from '@milkdown/kit/prose/view'

/// Whether no control has the focus: the focus is on the body, or on
/// nothing. With the editor in a shadow root, the root has no active
/// element also when a control out of the root has the focus, so the
/// document decides.
export function focusIsLost(view: EditorView) {
  const doc = view.dom.ownerDocument
  const active = doc.activeElement
  if (active == null || active === doc.body) return true
  const root = view.root
  return 'host' in root && active === root.host && root.activeElement == null
}
