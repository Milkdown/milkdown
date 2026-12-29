import type { DecorationAttrs } from '@milkdown/kit/prose/view'

import { colorStyle, peerOf } from './user'

// A character with no width. Without text next to it, some browsers do not
// draw the caret of the editor beside the cursor of a peer.
const WORD_JOINER = '\u2060'

/// Make the cursor of a peer, with a label.
export function buildCursor(user: unknown): HTMLElement {
  const { name, color } = peerOf(user)
  const cursor = document.createElement('span')
  cursor.className = 'milkdown-collab-cursor'
  cursor.setAttribute('style', colorStyle(color))
  const label = document.createElement('span')
  label.className = 'milkdown-collab-label'
  label.textContent = name
  cursor.append(WORD_JOINER, label, WORD_JOINER)
  return cursor
}

/// The attributes of the selection of a peer.
export function buildSelection(user: unknown): DecorationAttrs {
  return {
    class: 'milkdown-collab-selection',
    style: colorStyle(peerOf(user).color),
  }
}
