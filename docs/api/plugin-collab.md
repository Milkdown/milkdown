# @milkdown/plugin-collab

This plugin used to support collaborative editing for milkdown.

Please check the [collaborative editing guide](/docs/guide/collaborative-editing) to learn more.

```typescript
import { collab, collabServiceCtx } from '@milkdown/plugin-collab'

async function setup() {
  const editor = await Editor.make().use(collab).create()

  const doc = new Doc()
  const wsProvider = new WebsocketProvider('<YOUR_WS_HOST>', 'milkdown', doc)

  editor.action((ctx) => {
    const collabService = ctx.get(collabServiceCtx)

    collabService
      // bind doc and awareness
      .bindDoc(doc)
      .setAwareness(wsProvider.awareness)
      // connect yjs with milkdown
      .connect()
  })
}
```

## Plugin

@collab
@CollabReady

## Service

@collabServiceCtx
@CollabService
@CollabServiceOptions

## Transaction origin

While the service is connected, each transaction that comes from Yjs has an origin in its `transactionOriginMeta`:

| Transaction                                                                                                   | Origin                        |
| ------------------------------------------------------------------------------------------------------------- | ----------------------------- |
| A change of the shared document, and the content that a connect, a reconnect or a snapshot puts in the editor | `remoteOrigin` (`'remote'`)   |
| An undo or a redo of the local undo manager                                                                   | `historyOrigin` (`'history'`) |
| A local change                                                                                                | None                          |

```typescript
import { remoteOrigin, transactionOriginMeta } from '@milkdown/kit/core'

const isRemote = tr.getMeta(transactionOriginMeta) === remoteOrigin
```

`filterTransaction` of a plugin gets a transaction that another plugin appended before ProseMirror sets its `appendedTransaction` meta. So a filter cannot see that such a transaction follows a remote change.
