import { Crepe, CrepeFeature } from '@milkdown/crepe'
import { collab } from '@milkdown/crepe/feature/collab'
import '@milkdown/crepe/theme/common/style.css'
import '@milkdown/crepe/theme/common/collab.css'
import '@milkdown/crepe/theme/frame.css'
import { collabServiceCtx } from '@milkdown/plugin-collab'
import { callCommand } from '@milkdown/utils'
import {
  applyAwarenessUpdate,
  Awareness,
  encodeAwarenessUpdate,
  removeAwarenessStates,
} from 'y-protocols/awareness'
import { applyUpdate, Doc, encodeStateAsUpdate } from 'yjs'

import type { CollabPeer } from './types'

// Two Crepe editors that share a document. The page sends the updates of
// one document to the other one, as a provider does.

/// The chunks that the provider of the AI feature waits for.
const chunks: ((chunk: string | null) => void)[] = []

async function createPeer(name: 'a' | 'b', color: string) {
  const doc = new Doc()
  const awareness = new Awareness(doc)
  const crepe = new Crepe({
    root: `#${name}`,
    features: { [CrepeFeature.AI]: true },
    featureConfigs: {
      [CrepeFeature.AI]: {
        streaming: { throttleMs: 0 },
        provider: async function* () {
          for (;;) {
            const chunk = await new Promise<string | null>((resolve) =>
              chunks.push(resolve)
            )
            if (chunk === null) return
            yield chunk
          }
        },
      },
    },
  })
  const reports: CollabPeer['reports'] = []
  crepe
    .addFeature(collab, {
      fragment: doc.getXmlFragment('prosemirror'),
      awareness,
      user: { name: `User ${name}`, color },
    })
    .on((listener) =>
      listener.markdownUpdated((_, markdown, __, { origins }) => {
        reports.push({ markdown, origins: [...origins] })
      })
    )
  await crepe.create()
  return { crepe, doc, awareness, reports }
}

function link(from: CollabPeer, to: CollabPeer) {
  applyUpdate(to.doc, encodeStateAsUpdate(from.doc), 'remote')
  from.doc.on('update', (update: Uint8Array, origin: unknown) => {
    if (origin !== 'remote') applyUpdate(to.doc, update, 'remote')
  })
  const sendAwareness = (clients: number[]) =>
    applyAwarenessUpdate(
      to.awareness,
      encodeAwarenessUpdate(from.awareness, clients),
      'remote'
    )
  sendAwareness([from.awareness.clientID])
  from.awareness.on(
    'update',
    (
      change: { added: number[]; updated: number[]; removed: number[] },
      origin: unknown
    ) => {
      if (origin !== 'remote')
        sendAwareness([...change.added, ...change.updated, ...change.removed])
    }
  )
}

async function main() {
  const a = await createPeer('a', '#5e81ac')
  const b = await createPeer('b', '#a3be8c')
  link(a, b)
  link(b, a)

  globalThis.__peers__ = { a, b }
  globalThis.__setShared__ = (markdown) =>
    a.crepe.editor.action((ctx) => {
      ctx.get(collabServiceCtx).applyTemplate(markdown, () => true)
    })
  globalThis.__runAI__ = () =>
    a.crepe.editor.action(callCommand('RunAI', { instruction: 'Write' }))
  globalThis.__sendChunk__ = (chunk) => chunks.shift()?.(chunk)
  globalThis.__startStreaming__ = (options) =>
    a.crepe.editor.action(callCommand('StartStreaming', options))
  globalThis.__pushChunk__ = (token) =>
    a.crepe.editor.action(callCommand('PushChunk', token))
  globalThis.__endStreaming__ = () =>
    a.crepe.editor.action(callCommand('EndStreaming'))
  globalThis.__disconnectAwareness__ = () =>
    removeAwarenessStates(a.awareness, [a.awareness.clientID], 'disconnect')
}

main().catch(console.error)
