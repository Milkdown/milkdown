import type { Crepe } from '@milkdown/crepe'
import type { Awareness } from 'y-protocols/awareness'
import type { Doc } from 'yjs'

/// One editor of the page, with its own copy of the shared document.
export interface CollabPeer {
  crepe: Crepe
  doc: Doc
  awareness: Awareness
  /// What the `markdownUpdated` listener got.
  reports: { markdown: string; origins: (string | undefined)[] }[]
}
