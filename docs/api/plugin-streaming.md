# @milkdown/plugin-streaming

Streaming input plugin for [milkdown](https://milkdown.dev/). Streams markdown content token by token into the editor with progressive rendering, useful for AI-generated content.

## Usage

```typescript
import { Editor } from '@milkdown/kit/core'
import { streaming } from '@milkdown/kit/plugin/streaming'
import { commonmark } from '@milkdown/kit/preset/commonmark'

const editor = await Editor.make().use(commonmark).use(streaming).create()
```

### With Crepe

```typescript
import { Crepe } from '@milkdown/crepe'

const crepe = new Crepe({
  root: '#editor',
  features: {
    [Crepe.Feature.AI]: true, // Loads both streaming and diff plugins
  },
})
await crepe.create()
```

The plugin and its commands do not check if the editor is editable. They also stream into a read-only editor, for example a viewer of chat messages. The host decides if a stream can start. The AI feature of Crepe does not start one in a read-only editor, and it stops its own AI session when the editor becomes read-only. A stream that other code starts goes on.

## Streaming Content

Use the commands to control the streaming lifecycle:

```typescript
import { commandsCtx } from '@milkdown/kit/core'
import {
  startStreamingCmd,
  pushChunkCmd,
  endStreamingCmd,
  abortStreamingCmd,
} from '@milkdown/kit/plugin/streaming'

// Start streaming (replace mode — replaces entire document)
editor.action((ctx) => {
  ctx.get(commandsCtx).call(startStreamingCmd.key)
})

// Push tokens as they arrive
for await (const chunk of aiStream) {
  editor.action((ctx) => {
    ctx.get(commandsCtx).call(pushChunkCmd.key, chunk)
  })
}

// End streaming
editor.action((ctx) => {
  ctx.get(commandsCtx).call(endStreamingCmd.key)
})
```

## Insert at Cursor

Instead of replacing the entire document, you can insert streamed content at the current cursor position:

```typescript
editor.action((ctx) => {
  ctx.get(commandsCtx).call(startStreamingCmd.key, { insertAt: 'cursor' })
})
```

You can also pass a specific position number:

```typescript
editor.action((ctx) => {
  ctx.get(commandsCtx).call(startStreamingCmd.key, { insertAt: 42 })
})
```

A collapsed insert point between top-level blocks moves forward past each block that no other block can go before. For example, with `@milkdown/plugin-frontmatter`, `insertAt: 0` in a document that starts with a frontmatter inserts after the frontmatter.

### Insert Behavior by Context

The insert strategy depends on where the cursor is when streaming starts:

| Cursor Position                  | Behavior                                                                           |
| -------------------------------- | ---------------------------------------------------------------------------------- |
| Empty paragraph                  | Replaces the empty paragraph with streamed blocks                                  |
| Paragraph / heading / blockquote | First line merges into current block, remaining lines inserted as new blocks after |
| List item                        | Same as above — first line merges, rest inserted after the list                    |
| Code block                       | All content inserted as plain text, newlines preserved                             |
| Table cell                       | All content inserted as plain text, newlines collapsed to spaces                   |
| Between blocks (depth 0)         | Full markdown parse, inserted as block nodes                                       |

The parser reads the buffer as a whole document. Some blocks are valid only at the start of a document, such as a frontmatter of `@milkdown/plugin-frontmatter`. When the parsed blocks cannot go at the insert point, the plugin parses the buffer again after a blank line. The buffer then gets the meaning that it has at that place, as when you load the whole document. For example, the fences of a frontmatter in the middle of a document become a thematic break and the underline of a heading.

## Replace Selection

You can replace the current text selection with streamed content:

```typescript
editor.action((ctx) => {
  ctx.get(commandsCtx).call(startStreamingCmd.key, { insertAt: 'selection' })
})
```

When the selection is non-empty, the selected range is replaced by the streamed content as it arrives. When the selection is collapsed (empty), this behaves identically to `insertAt: 'cursor'`.

The insert strategy is resolved based on the position at `selection.from`. For example, if the selection starts inside a paragraph, the `split-block` strategy is used; if it starts inside a code block, plain-text insertion is used.

After streaming ends, aborting with `keep: false` restores the original document including the selected text. Diff review mode also works correctly — the diff shows the original selection being replaced.

## Diff Review After Streaming

When the diff plugin is also loaded (e.g. via `Crepe.Feature.AI` in Crepe, or by manually calling `editor.use(diff)` on a standalone editor), you can hand off to diff review mode after streaming ends:

```typescript
// End streaming and enter diff review
editor.action((ctx) => {
  ctx.get(commandsCtx).call(endStreamingCmd.key, { diffReview: true })
})
```

This restores the original document and shows the streamed content as a diff that users can accept or reject. See [@milkdown/plugin-diff](./plugin-diff.md) for diff review commands.

While streaming is active, the streaming plugin rejects the start of a diff review, for example by `startDiffReviewCmd`. Such a review would block the transaction that ends the stream and lock the editor. `endStreamingCmd` starts its own review after the stream ends.

You can also enable diff review by default in the config:

```typescript
import { streamingConfig } from '@milkdown/kit/plugin/streaming'

editor.config((ctx) => {
  ctx.update(streamingConfig.key, (prev) => ({
    ...prev,
    diffReviewOnEnd: true,
  }))
})
```

## Aborting

```typescript
// Abort and put the original content back
editor.action((ctx) => {
  ctx.get(commandsCtx).call(abortStreamingCmd.key, { keep: false })
})

// Abort but keep partial content
editor.action((ctx) => {
  ctx.get(commandsCtx).call(abortStreamingCmd.key, { keep: true })
})
```

An abort with `keep: false` puts back the content that the range of the stream had when the stream started. The range is the insert point or the selection, or the full document when `insertAt` is not set.

## Collaboration

A stream locks the local edits of the editor. It does not lock remote changes: a transaction whose `transactionOriginMeta` is `remoteOrigin`. `@milkdown/plugin-collab` sets this origin, so a stream in a collaborative editor needs no configuration. The peers see the content while it streams.

What a remote change does depends on its place:

| Place of the change                        | Result                                                                             |
| ------------------------------------------ | ---------------------------------------------------------------------------------- |
| Before or after the range, or at its edges | The range moves, and the stream goes on. An abort keeps the change.                |
| In the range                               | The stream goes on. The next flush writes over the change.                         |
| Across an edge of the range                | The stream ends and keeps its content. `onInterrupted` gets the reason `conflict`. |

One update can have edits both before and after the range. The stream goes on when the top-level blocks that have the range do not change in that update. Else it counts as a change across an edge.

A stream of blocks can split a block. A change of the structure right after the range, such as a new block between the content and the rest of the split block, also ends the stream with `conflict`. The change and the content stay. A change of only the attributes of the rest, such as the level of a heading, does not end the stream. An abort joins the two parts again, so it drops this change.

Use `insertAt` in a collaborative editor. A stream with no `insertAt` owns the full document, so it writes over the edits of all peers.

```typescript
import { streamingConfig } from '@milkdown/kit/plugin/streaming'

editor.config((ctx) => {
  ctx.update(streamingConfig.key, (prev) => ({
    ...prev,
    onInterrupted: (reason) => console.warn('Stream interrupted', reason),
  }))
})
```

The transactions of a stream that change the document have the origin `'streaming'`.

## Session Id

Only one session is active at a time, and the commands act on the session that is active. A producer of an old session can thus continue to run after you abort the session and start a new one. Its chunks then go into the new session, and its call of `endStreamingCmd` ends the new session.

To prevent this, give each session an id and pass the id with each command. A command with an id does nothing and returns `false` when a different session is active.

```typescript
async function run(aiStream: AsyncIterable<string>) {
  const id = crypto.randomUUID()
  const commands = editor.ctx.get(commandsCtx)

  if (!commands.call(startStreamingCmd.key, { id })) return

  for await (const chunk of aiStream) {
    // Stop when the session is aborted or replaced.
    if (!commands.call(pushChunkCmd.key, { chunk, id })) return
  }

  commands.call(endStreamingCmd.key, { id })
}
```

The id is optional. A command without an id acts on each active session, also on a session that has an id. `abortStreamingCmd` accepts an id in the same way. To read the id of the active session, use `streamingPluginKey.getState(state)?.id`.

## Plugin Configuration

```typescript
import { streamingConfig } from '@milkdown/kit/plugin/streaming'

editor.config((ctx) => {
  ctx.update(streamingConfig.key, (prev) => ({
    ...prev,
    throttleMs: 100, // Flush interval in ms (default: 100)
    scrollFollow: true, // Auto-scroll to follow content (default: true)
    diffReviewOnEnd: false, // Enter diff review on end (default: false)
  }))
})
```

## Custom Insert Strategy

You can customize how content is inserted at different cursor positions by providing an `insertStrategy` resolver:

```typescript
import {
  defaultInsertStrategy,
  streamingConfig,
} from '@milkdown/kit/plugin/streaming'

editor.config((ctx) => {
  ctx.update(streamingConfig.key, (prev) => ({
    ...prev,
    insertStrategy: (resolved) => {
      // Custom: treat blockquote as plain text
      for (let d = resolved.depth; d > 0; d--) {
        if (resolved.node(d).type.name === 'blockquote')
          return { type: 'plain-text', preserveNewlines: false }
      }
      // Fall back to default for everything else
      return defaultInsertStrategy(resolved)
    },
  }))
})
```

### Strategy Types

| Type                                                 | Description                                                                              |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------------- |
| `{ type: 'plain-text', preserveNewlines?: boolean }` | Insert as plain text. Use `preserveNewlines: true` for code blocks.                      |
| `{ type: 'split-block' }`                            | First line merges as text into current block, remaining lines parsed as markdown blocks. |
| `{ type: 'block' }`                                  | Parse entire buffer as markdown and insert as blocks between the blocks at the position. |

## Plugin

@streaming
@streamingPlugin
@streamingPluginKey
@streamingConfig

## Commands

@startStreamingCmd
@pushChunkCmd
@endStreamingCmd
@abortStreamingCmd

## Utilities

@defaultInsertStrategy
@applyStreamingAction

## Types

@StreamingState
@StreamingInterruptReason
@StreamingConfig
@StartStreamingOptions
@PushChunkOptions
@EndStreamingOptions
@AbortStreamingOptions
@InsertStrategy
@InsertStrategyResolver
@StreamingAction
