import type { MilkdownPlugin } from '@milkdown/ctx'
import type { $Ctx } from '@milkdown/utils'

import { createSlice } from '@milkdown/ctx'

import type { CommentConfig } from './types'

import { withMeta } from './__internal__/with-meta'
import { createMemoryCommentStore } from './store'

/// A counter for the IDs of an environment with no `crypto.randomUUID`.
function createIdFactory(): () => string {
  let next = 1
  return () =>
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${(next++).toString(36)}`
}

/// Make the default configuration. Each editor gets its own object and
/// its own store, so the threads of one editor do not reach another.
function createDefaultConfig(): CommentConfig {
  return {
    store: createMemoryCommentStore(),
    author: { id: 'anonymous', name: 'Anonymous' },
    createId: createIdFactory(),
    showResolved: false,
    anchorUpdateDelay: 500,
  }
}

const commentConfigSlice = createSlice<CommentConfig, 'commentConfig'>(
  createDefaultConfig(),
  'commentConfig'
)

/// The configuration context for the comment plugin.
///
/// ```typescript
/// editor.config((ctx) => {
///   ctx.update(commentConfig.key, (prev) => ({
///     ...prev,
///     store: myStore,
///     author: { id: 'u1', name: 'Mirone' },
///   }))
/// })
/// ```
///
/// This is `$ctx` with one difference: each editor gets a new default
/// object, where `$ctx` gives the same object to all editors.
export const commentConfig: $Ctx<CommentConfig, 'commentConfig'> =
  Object.assign(
    ((ctx) => {
      ctx.inject(commentConfigSlice, createDefaultConfig())
      return () => () => {
        ctx.remove(commentConfigSlice)
      }
    }) satisfies MilkdownPlugin,
    { key: commentConfigSlice }
  )

withMeta(commentConfig, {
  displayName: 'Ctx<commentConfig>',
  kind: 'Ctx',
  target: 'commentConfig',
  group: 'Comment',
})
