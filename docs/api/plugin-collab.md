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

## Repairs of the document

Some plugins repair the document after each change, for example the plugin that keeps an empty paragraph at the end. They do not act on a change that the shared document already has, because each peer would then add the same repair. The peer that makes a change also repairs it.

So content that no editor made, and content that two peers changed at the same time, stays as it is until a later local change. Each plugin looks only at what that change touches: the line ends of a code block need a change in this block, and the alignment of a table needs a change in this table. For example, a template that ends in a code block has no empty paragraph after it. Put the empty paragraph in the template if you need it.

Use `isSyncedChain` of `@milkdown/kit/core` to follow the same rule in your plugin.
