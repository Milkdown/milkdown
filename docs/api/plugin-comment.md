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

The editor of the user who removed the content writes an anchor with an empty range (`from` equal to `to`) to the store. An editor that opens the document later then knows that the content was removed, and does not put the thread on the same text at another place. An editor that gets the change from a shared document does not write.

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

The editors do not correct such a difference. Each editor writes the anchor of a thread after its own user changes the place of that thread, and an editor that opens the document later gets its ranges from these anchors.

The peers must share the threads. Give each editor a store that reads and writes the same data.

## The Store

The default store keeps the threads in memory, for one editor. To keep the threads on a server, or to share them between users, give a store that implements `CommentStore`:

```typescript
import { createMemoryCommentStore } from '@milkdown/kit/plugin/comment'

const store = createMemoryCommentStore(threadsFromServer)
store.subscribe(() => save(store.list()))

ctx.update(commentConfig.key, (prev) => ({ ...prev, store }))
```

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
@CommentThreadView
@CommentState
@CommentAction
@AddCommentThreadOptions
@ReplyToCommentThreadOptions
@ResolveCommentThreadOptions
