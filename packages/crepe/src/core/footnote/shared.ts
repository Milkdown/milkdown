import type { Node } from '@milkdown/kit/prose/model'

import { footnoteKey } from '@milkdown/kit/preset/gfm'

export const referenceName = 'footnote_reference'
export const definitionName = 'footnote_definition'

/// A definition in a document, with its position.
export interface DefinitionAt {
  node: Node
  pos: number
  key: string
}

/// The definitions of a document, in document order.
export function definitionsOf(doc: Node): DefinitionAt[] {
  const found: DefinitionAt[] = []
  doc.descendants((node, pos) => {
    if (node.type.name === definitionName)
      found.push({ node, pos, key: footnoteKey(node.attrs.label) })
    // A definition is a block, so there is none in a text block.
    return !node.isTextblock
  })
  return found
}

/// Make a button with an icon. The icon is one of the icons of crepe, so
/// it is safe as HTML. The button does not take the focus from the
/// editor.
export function iconButton(
  icon: string,
  label: string,
  onClick: () => void
): HTMLButtonElement {
  const button = document.createElement('button')
  button.type = 'button'
  button.title = label
  button.setAttribute('aria-label', label)
  button.innerHTML = icon
  button.addEventListener('mousedown', (event) => event.preventDefault())
  button.addEventListener('click', (event) => {
    event.preventDefault()
    onClick()
  })
  return button
}
