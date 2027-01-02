# @milkdown/plugin-comment

Comment plugin for [milkdown](https://milkdown.dev/). A user can add a thread of comments to a range of text or to one node.

The plugin follows each thread through the changes of the document and marks its range. It has no user interface and no styles. Your app owns the store of the threads, the users and the permissions.

## Usage

```typescript
import { Editor } from '@milkdown/kit/core'
import { comment, commentConfig } from '@milkdown/kit/plugin/comment'
import { commonmark } from '@milkdown/kit/preset/commonmark'

const editor = await Editor.make()
  .config((ctx) => {
    ctx.update(commentConfig.key, (prev) => ({
      ...prev,
      author: { id: 'u1', name: 'Mirone' },
    }))
  })
  .use(commonmark)
  .use(comment)
  .create()
```

The package is also available alone as `@milkdown/plugin-comment`.

## The Anchor Is Not in the Document

The place of a thread is data of the thread. It is not a mark and not an attribute of a node. Thus:

- A comment does not change the document or its Markdown.
- A user can add a comment in a read-only editor and during a diff review.
- A thread can be on content that cannot have marks, such as the text of a code block.
- The ranges of two threads can overlap.

The plugin keeps the range of each thread in its state and moves it with each change of the document. The store keeps a `CommentAnchor`: the positions of the range, the text of the range, and the text before and after it. When the editor starts, the plugin uses the positions if the document has the text of the anchor there. Else it searches the text.

## Adding a Thread

`addCommentThreadCmd` adds a thread on the selection:

```typescript
import { addCommentThreadCmd } from '@milkdown/kit/plugin/comment'
import { callCommand } from '@milkdown/kit/utils'

editor.action(
  callCommand(addCommentThreadCmd.key, { body: 'Is this number correct?' })
)
```

The command returns `false` when the selection is empty or the comment has no text. Give a `range` to add the thread at another place. `addCommentThread` does the same and returns the thread:

```typescript
import { addCommentThread } from '@milkdown/kit/plugin/comment'

const thread = editor.action((ctx) =>
  addCommentThread(ctx, { body: 'Check this.', range: { from: 5, to: 12 } })
)
```

A range that is exactly one node with no text, such as an image, makes a thread on that node.

## Reading the Threads

`getCommentThreads` gives each thread with its range in the current document:

```typescript
import { editorViewCtx } from '@milkdown/kit/core'
import { getCommentThreads } from '@milkdown/kit/plugin/comment'

const { state } = editor.ctx.get(editorViewCtx)
for (const { thread, range } of getCommentThreads(state)) {
  // `range` is `null` for a detached thread.
}
```

To update a user interface, subscribe to the store for a change of the threads, and read the ranges after a change of the editor state.

## Detached Threads

When a user deletes the content of a thread, the thread is detached: its range is `null`. The thread stays open, and its anchor keeps the text that it had, so a user interface can show the thread with that text.

The editor of the user who removed the content writes an anchor with an empty range (`from` equal to `to`) to the store. An editor that opens the document later then knows that the content was removed, and does not put the thread on the same text at another place. An editor that gets the change from a shared document does not write. With a range codec, each other editor that uses the store then detaches the thread too. See [With Yjs](#with-yjs).

When a later change puts the content back at its place, for example an undo, the thread is attached again. The content must have the text around it in its block that the anchor has: at least half of the characters. Thus the thread does not go to the same word at another place. A word of an anchor is also not found inside a longer word.

A transaction that replaces a block, or moves it, removes the content of a thread and puts it in again. The thread then goes with its content. It is not detached, and `onDetach` does not run.

A thread can also have no place because the document did not have its content when the thread came from the store, for example when the editor gets its document after the threads. Such a thread gets its place when the document gets the content of its anchor, with the text around it that the anchor has.

To resolve or remove a detached thread, set `onDetach` in `commentConfig`:

```typescript
ctx.update(commentConfig.key, (prev) => ({
  ...prev,
  onDetach: (thread) => prev.store.setResolved(thread.id, true),
}))
```

The plugin calls it only in the editor of the user who made the change, and not for a change that comes from a shared document. Thus two peers do not write the same change to the store.

## Collaboration

The plugin works with `@milkdown/plugin-collab`. A collaboration binding replaces the full document of the editor for each change of a peer, so the plugin compares the document before and after the change to move the ranges. The same is true for each other transaction that replaces the full document, such as `replaceAll`.

The comparison cannot always tell where a change was. Thus the range of a thread in the editor of the peer who made a change and the range in your editor can differ:

- When the change is at an edge of the range, the two ranges can differ by the text that changed.
- When one update of a peer changes much of the document, for example a block that moves far, the thread can be detached in your editor and attached in the editor of the peer.

Without a range codec, the editors do not correct such a difference. Each editor writes the anchor of a thread after its own user changes the place of that thread, and an editor that opens the document later gets its ranges from these anchors.

The peers must share the threads. Give each editor a store that reads and writes the same data.

### With Yjs

`@milkdown/plugin-collab` has a range codec and a store for a Yjs document, in the entry `@milkdown/kit/plugin/collab-comment`. With them, the threads are in the shared document, and the editors agree on the range of each thread:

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

A range codec writes a range as a value that stays correct when a peer changes the document. The plugin keeps the value in the `stable` field of the anchor. With a codec, the anchor of the store is the only source of the place of a thread:

- After a change of a peer, and after a change of an anchor in the store, each editor reads the range from the anchor. Two editors with the same document and the same anchor thus have the same range.
- After a change of its own user, an editor knows the new range from the steps of the change. When the anchor gives another range, the editor writes a new anchor after `anchorUpdateDelay`, and each editor takes it. For a thread that the change detached, it writes an anchor with an empty range. An editor does not write when a range only moves.
- A value of the codec can stop to give a range, for example when a user splits a paragraph: the collaboration binding then makes the content again with new identities. Each editor keeps the thread on its text until the new anchor comes. When no anchor comes, an editor writes the place that it has, after four times `anchorUpdateDelay`.

Thus the ranges of two editors can differ for a short time after a change, until the anchor of the editor that made the change comes. When two users change the content of one thread at the same time, the two editors write an anchor, the store keeps one of them, and each editor takes that one.

You can write a codec for another collaboration binding. See `CommentRangeCodec`.

## The Store

The default store keeps the threads in memory, for one editor. To keep the threads on a server, or to share them between users, give a store that implements `CommentStore`:

```typescript
import { createMemoryCommentStore } from '@milkdown/kit/plugin/comment'

const store = createMemoryCommentStore(threadsFromServer)
store.subscribe(() => save(store.list()))

ctx.update(commentConfig.key, (prev) => ({ ...prev, store }))
```

The plugin dispatches a transaction in a listener of the store. Thus a store in a shared document must not call its listeners while the editor takes a change of the content of that document. `createYjsCommentStore` calls them in a microtask for such a change.

Each method of a store is synchronous. A store with a server applies a change to its own data at once, calls its listeners, and sends the change later.

After a change of the user moves an anchor or changes its text, the plugin writes the new anchor to the store with `updateAnchor`. It waits `anchorUpdateDelay` milliseconds, so fast typing makes one write. A change that comes from a shared document does not cause a write.

## Agent Tools

`@milkdown/plugin-agent` has four tools that let an agent read and write comments: `list_comments`, `add_comment`, `reply_comment` and `resolve_comment`. See [Comment Tools](./plugin-agent.md#comment-tools).

## Styling

The plugin adds these classes and one attribute to the range of a thread. It has no styles.

| Name                         | Description                                         |
| ---------------------------- | --------------------------------------------------- |
| `.milkdown-comment`          | The range of a thread                               |
| `.milkdown-comment-active`   | The range of the active thread                      |
| `.milkdown-comment-resolved` | The range of a resolved thread, with `showResolved` |
| `data-comment-thread`        | The attribute with the ID of the thread             |

By default the range of a resolved thread has no mark. Set `showResolved` in `commentConfig` to mark it.

## Plugin

@comment
@commentPlugin
@commentPluginKey
@commentConfig

## Commands

@addCommentThreadCmd
@replyToCommentThreadCmd
@resolveCommentThreadCmd
@removeCommentThreadCmd
@setActiveCommentThreadCmd

## Utilities

@addCommentThread
@replyToCommentThread
@getCommentThreads
@commentThreadsAt
@getActiveCommentThread
@createMemoryCommentStore
@getCommentText
@findCommentText
@followCommentRange

## Types

@CommentConfig
@CommentStore
@CommentThread
@Comment
@CommentAuthor
@CommentAnchor
@CommentQuote
@CommentRange
@CommentRangeCodec
@CommentThreadView
@CommentState
@CommentAction
@AddCommentThreadOptions
@ReplyToCommentThreadOptions
@ResolveCommentThreadOptions
