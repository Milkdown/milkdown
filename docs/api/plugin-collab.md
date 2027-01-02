# @milkdown/plugin-collab

This plugin adds collaborative editing to milkdown, with [Yjs](https://yjs.dev/).

Please check the [collaborative editing guide](/docs/guide/collaborative-editing) to learn more.

## Usage

Install the packages of Yjs. They are optional peer dependencies of `@milkdown/kit` and of `@milkdown/plugin-collab`, so your package manager does not install them for you:

```sh
npm install yjs y-prosemirror y-protocols
```

This example also uses `y-websocket` as the provider. Install it, or use another provider.

```typescript
import { Editor } from '@milkdown/kit/core'
import { collab, collabServiceCtx } from '@milkdown/kit/plugin/collab'
import { commonmark } from '@milkdown/kit/preset/commonmark'
import { WebsocketProvider } from 'y-websocket'
import { Doc } from 'yjs'

async function setup() {
  const editor = await Editor.make().use(commonmark).use(collab).create()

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

@docToMarkdown
@markdownToFragment

@readPeerPosition

## Markdown on a server

`docToMarkdown` and `markdownToFragment` convert between a shared document and markdown. They need no view and no DOM, so they also work on a server:

```typescript
import { Editor } from '@milkdown/kit/core'
import { docToMarkdown } from '@milkdown/kit/plugin/collab'
import { commonmark } from '@milkdown/kit/preset/commonmark'
import { gfm } from '@milkdown/kit/preset/gfm'

const editor = await Editor.make()
  .enableView(false)
  .use(commonmark)
  .use(gfm)
  .create()

// For example in `onStoreDocument` of a Hocuspocus server.
const markdown = editor.action(docToMarkdown(document))
```

- **The shared document is the only source of the content.** The markdown is an export. Do not write the markdown back to the shared document each time that it loads: each peer that does this adds its own copy of the content. Use `markdownToFragment` to make a document for the first time, or to overwrite a document on purpose.
- **Use the same schema on the server and in the editors.** With a smaller schema, the shared document does not change, but the markdown is not complete. It does not have the nodes that the schema does not know. It also does not have the text around a mark that the schema does not know.

A Crepe editor has the schema of the `commonmark` and `gfm` presets, and these features add more:

| Feature                    | Nodes         | Plugins                                                                                                                                  |
| -------------------------- | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `CrepeFeature.ImageBlock`  | `image-block` | `imageBlockComponent` of `@milkdown/kit/component/image-block`                                                                           |
| `CrepeFeature.Latex`       | `math_inline` | Not exported. Without them, a server does not export inline math, and it exports a math block as a code block with the language `LaTeX`. |
| `CrepeFeature.Frontmatter` | `frontmatter` | `frontmatter` of `@milkdown/kit/plugin/frontmatter`                                                                                      |
| `CrepeFeature.Mdx`         | `mdx_*`       | `mdx` of `@milkdown/kit/plugin/mdx`                                                                                                      |

## Schema of the editors

All editors of a document must have the same schema. When `y-prosemirror` reads a node or a mark that the schema of the editor does not have, it deletes this content from the shared document, for all peers.

So `connect` looks for such content first. When there is some, it throws a `collabSchemaMismatch` error with the names, and does not connect. `applyTemplate` and a `bindDoc` to another document do the same check. The check does not see content that arrives after the connect.

The check also does not look at attributes. `gfm` keeps the state of a task in an attribute of the list item. An editor with only `commonmark` connects to a document with tasks, and an edit of a task then deletes its state.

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

## AI in a shared document

The table shows what the peers see while a user works with AI, and what the undo of this user does:

| Feature                    | The shared document changes | The peers see              | Undo of the user       |
| -------------------------- | --------------------------- | -------------------------- | ---------------------- |
| Stream, `direct` mode      | At each flush               | The content while it grows | One step for a stream  |
| Stream, `review` mode      | At each accept              | Only the accepted changes  | One step for an accept |
| Agent, `direct` mode       | At each write               | The result of each write   | One step for a write   |
| Agent, `review` mode       | At each accept              | Only the accepted changes  | One step for an accept |
| Diff review, from any code | At each accept              | Only the accepted changes  | One step for an accept |

The changes that a user reviews are decorations of the editor of this user. They are not in the shared document, and not in the awareness. `runAICmd` of Crepe uses the `review` mode by default.

In the collab feature of Crepe, the peers also see which range a `direct` stream writes, with the name of the user. The stream writes over the edits of the peers in this range. The mark, and the cursors and selections of the peers, do not show in a code block of CodeMirror.

## Comments

The entry `@milkdown/kit/plugin/collab-comment` has two functions for [`@milkdown/plugin-comment`](./plugin-comment.md): a range codec and a store. With them, the threads are in the shared document, and the editors agree on the range of each thread.

```typescript
import {
  createYjsCommentStore,
  yjsRangeCodec,
} from '@milkdown/kit/plugin/collab-comment'
import { commentConfig } from '@milkdown/kit/plugin/comment'

const store = createYjsCommentStore(doc.getMap('comments'))

ctx.update(commentConfig.key, (prev) => ({
  ...prev,
  store,
  rangeCodec: yjsRangeCodec(),
}))
```

The two functions are also available as `@milkdown/plugin-collab/comment`. It is a separate entry, so an app that does not use it does not load the comment plugin.

- The codec needs `yjs` 13.6.21 or later, which is the minimum version of this package. An earlier version gives different ranges to the peers after an undo.
- A position in a block that a peer deleted gives no range, for each peer. Yjs removes the content of a deleted block from the memory of a client, but not from a client whose undo manager keeps it, so only some peers can read such a position. The comment plugin then uses the text of the anchor.
- `yjsRangeCodec` writes the range of a thread as two relative positions of Yjs: the first character of the range and its last character. Thus text that a peer types at an edge of the range stays outside the range. It gives each peer the same range for the same shared document: it does not follow the link that Yjs keeps after an undo, because only the client of the user who made the undo has that link. While the editor is not connected, the codec is not ready (`isReady`): it writes and reads no value, the comment plugin uses the text of the anchor, and the plugin does not write the anchors of the threads that the user moves or detaches in that time, because the shared document does not have these changes.
- `createYjsCommentStore` keeps each thread as a map, its comments as an array, and each comment as a map. Thus two peers can add a comment to one thread at the same time. Use a map that is not in the scope of the undo manager: the default undo manager tracks only the fragment of the content. Call `destroy` of the store when no editor uses it.

One transaction of Yjs can have a change of the threads and a change of the content, for example an update of a peer after a connection comes back. The editor must take the content first, so the store calls its listeners in a microtask for such a transaction. Do not put a change of the store and a change of the content in one `doc.transact` of your own, and then read the threads of the editor in the same task.

See [With Yjs](./plugin-comment.md#with-yjs) in the docs of the comment plugin for how the editors agree on a range.

## Undo history

While the service is connected, the undo manager of Yjs is the history in `editorHistoryCtx` of `@milkdown/kit/core`. It undoes only the changes of this editor. The keys and the commands of `@milkdown/plugin-history` use it with no configuration. The service also removes the ProseMirror plugin of `@milkdown/plugin-history`, which cannot undo after a remote change. A disconnect puts it back, with no undo steps.

```typescript
import { editorHistoryCtx, editorViewCtx } from '@milkdown/kit/core'

editor.action((ctx) => {
  const { state, dispatch } = ctx.get(editorViewCtx)
  ctx.get(editorHistoryCtx)?.undo(state, dispatch)
})
```

Use `editorHistoryCtx`, or `undoCommand` and `redoCommand`, and not the `undo` and `redo` of `y-prosemirror`. A diff review and a stream lock only `editorHistoryCtx`.

## Repairs of the document

Some plugins repair the document after each change, for example the plugin that keeps an empty paragraph at the end. They do not act on a change that the shared document already has, because each peer would then add the same repair. The peer that makes a change also repairs it.

So content that no editor made, and content that two peers changed at the same time, stays as it is until a later local change. Each plugin looks only at what that change touches: for example, the line ends of a code block need a change in this block. A template that ends in a code block has no empty paragraph after it. Put the empty paragraph in the template if you need it.

Use `isSyncedChain` of `@milkdown/kit/core` to follow the same rule in your plugin.
