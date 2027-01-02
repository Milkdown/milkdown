import type { MilkdownPlugin } from '@milkdown/ctx'
import type { $Ctx } from '@milkdown/utils'

import { createSlice } from '@milkdown/ctx'

import type { CommentConfig } from './types'

import { withMeta } from './__internal__/with-meta'
import { createMemoryCommentStore } from './store'

/// Make the function that gives a new ID. In an environment with no
/// `crypto.randomUUID`, an ID has the time, a random part of this
/// editor and a counter. Thus two editors with one store do not make
/// the same ID at the same time.
function createIdFactory(): () => string {
  const editor = Math.random().toString(36).slice(2, 10)
  let next = 1
  return () =>
    globalThis.crypto?.randomUUID?.() ??
    `${Date.now().toString(36)}-${editor}-${(next++).toString(36)}`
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
