# @milkdown/plugin-listener

Listener plugin for milkdown.

## Usage

```typescript
import { Editor } from '@milkdown/kit/core'
import { listener, listenerCtx } from '@milkdown/kit/plugin/listener'
import { commonmark } from '@milkdown/kit/preset/commonmark'
import { nord } from '@milkdown/theme-nord'

Editor.make()
  .config((ctx) => {
    const listener = ctx.get(listenerCtx)

    listener.markdownUpdated((ctx, markdown, prevMarkdown) => {
      if (markdown !== prevMarkdown) {
        YourMarkdownUpdater(markdown)
      }
    })
  })
  .use(listener)
  // use other plugins
  .create()
```

By default the listeners are called 200ms after the last change. Set
`listenerConfigCtx` to wait another time, or `0` to call them right after
each change. `flush` calls them now for the changes that wait:

```typescript
import { transactionOriginMeta } from '@milkdown/kit/core'
import { listenerConfigCtx, listenerCtx } from '@milkdown/kit/plugin/listener'

Editor.make().config((ctx) => {
  ctx.set(listenerConfigCtx, { debounce: 500 })

  ctx.get(listenerCtx).markdownUpdated((ctx, markdown, prevMarkdown, info) => {
    // Skip the changes that the host set off itself, with
    // `setMarkdown(markdown, { origin: 'host' })`. A plugin can have
    // changed the document after such a change, so the markdown can
    // still differ from the one that was set. Compare it when that
    // matters.
    if (info.origins.every((origin) => origin === 'host')) return
    save(markdown)
  })
})

// Later, for example before the page is closed:
editor.action((ctx) => ctx.get(listenerCtx).flush())
```

## Collaboration

With `@milkdown/plugin-collab`, the listeners also get the changes of the peers. Each editor of the document reports the same change, so a listener that saves the markdown saves it one time for each peer. Save the document on the server, see [Markdown on a server](./plugin-collab.md#markdown-on-a-server), or skip the changes of the peers:

```typescript
import { remoteOrigin } from '@milkdown/kit/core'

listener.markdownUpdated((ctx, markdown, prevMarkdown, { origins }) => {
  if (origins.every((origin) => origin === remoteOrigin)) return
  save(markdown)
})
```

| Change                                                                   | Reported | Origin             |
| ------------------------------------------------------------------------ | -------- | ------------------ |
| A change of this editor                                                  | Yes      | Its origin, if any |
| A change of a peer                                                       | Yes      | `remoteOrigin`     |
| The content that a connect, a reconnect or a snapshot puts in the editor | Yes      | `remoteOrigin`     |
| An undo or a redo of this editor, with a collaboration binding           | Yes      | `historyOrigin`    |
| A transaction with `addToHistory` set to `false`, with an origin         | Yes      | Its origin         |
| A transaction with `addToHistory` set to `false`, with no origin         | No       |                    |

- **Skip the reports that have only `remoteOrigin` when you save.** A connect to a shared document that is not synced yet puts an empty document in the editor. The listeners then get an empty markdown, and a listener that saves it overwrites the stored document.
- **Do not change the document from a report of a remote change when `debounce` is `0`.** The listener then runs while the binding applies the change, and the binding does not send what the listener changes.

## Plugin

@key
@listener

## Listener

@listenerCtx

@ListenerManager
@Subscribers
@UpdatedListener
@MarkdownUpdatedListener
@StateUpdatedListener
@UpdateInfo

## Config

@listenerConfigCtx
@ListenerConfig
