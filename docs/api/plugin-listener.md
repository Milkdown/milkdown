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
