import type { Doc } from 'yjs'

import {
  applyAwarenessUpdate,
  type Awareness,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness'
import { applyUpdate, encodeStateAsUpdate, encodeStateVector } from 'yjs'

/// A message between the tabs of one room.
type Message =
  /// A tab joins the room. `vector` tells what its document has.
  | { type: 'hello'; vector: Uint8Array }
  /// The answer to `hello`: the changes that the new tab does not have,
  /// and what the document of the sender has.
  | { type: 'sync'; update: Uint8Array; vector: Uint8Array }
  /// A change of the document.
  | { type: 'update'; update: Uint8Array }
  /// A change of the awareness: the users and their cursors.
  | { type: 'awareness'; update: Uint8Array }

/// A provider for Yjs that sends the changes of a document to the other
/// tabs of the same browser, with a `BroadcastChannel`. It needs no
/// server. Each tab with the same `room` shares one document.
///
/// It is for this demo. It does not keep the document: when the last tab
/// of a room closes, the document is gone.
export function createBroadcastProvider(
  room: string,
  doc: Doc,
  awareness: Awareness
) {
  const channel = new BroadcastChannel(`milkdown-storybook-collab:${room}`)
  // The origin of the changes that come from the channel. The provider
  // does not send them back.
  const origin = channel
  const post = (message: Message) => channel.postMessage(message)

  const sendAwareness = (clients: number[]) => {
    if (clients.length === 0) return
    post({
      type: 'awareness',
      update: encodeAwarenessUpdate(awareness, clients),
    })
  }

  const onUpdate = (update: Uint8Array, from: unknown) => {
    if (from !== origin) post({ type: 'update', update })
  }
  const onAwareness = (
    change: Record<'added' | 'updated' | 'removed', number[]>,
    from: unknown
  ) => {
    if (from === origin) return
    sendAwareness([...change.added, ...change.updated, ...change.removed])
  }

  channel.addEventListener('message', (event: MessageEvent<Message>) => {
    const message = event.data
    switch (message.type) {
      case 'hello':
        post({
          type: 'sync',
          update: encodeStateAsUpdate(doc, message.vector),
          vector: encodeStateVector(doc),
        })
        sendAwareness([...awareness.getStates().keys()])
        break
      case 'sync':
        applyUpdate(doc, message.update, origin)
        // The tab that answered can miss changes of this tab.
        post({
          type: 'update',
          update: encodeStateAsUpdate(doc, message.vector),
        })
        break
      case 'update':
        applyUpdate(doc, message.update, origin)
        break
      case 'awareness':
        applyAwarenessUpdate(awareness, message.update, origin)
        break
    }
  })

  doc.on('update', onUpdate)
  awareness.on('update', onAwareness)
  post({ type: 'hello', vector: encodeStateVector(doc) })
  sendAwareness([doc.clientID])

  return {
    /// Leave the room. The other tabs remove the cursor of this tab.
    destroy: () => {
      removeAwarenessStates(awareness, [doc.clientID], 'leave')
      doc.off('update', onUpdate)
      awareness.off('update', onAwareness)
      channel.close()
    },
  }
}
