import type { Node } from '@milkdown/prose/model'
import type { EditorState, Transaction } from '@milkdown/prose/state'
import type { Mapping } from '@milkdown/prose/transform'

import { isSyncedChain } from '@milkdown/core'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { Decoration, DecorationSet } from '@milkdown/prose/view'
import { $prose } from '@milkdown/utils'

import type {
  CommentAnchor,
  CommentConfig,
  CommentRange,
  CommentThread,
  CommentThreadView,
} from './types'

import { withMeta } from './__internal__/with-meta'
import { anchorNodeAt, createAnchor, resolveAnchor, sameAnchor } from './anchor'
import { commentConfig } from './comment-config'

/// The number of positions around a range in which a change counts as a
/// change of the text next to the range. It is the number of positions
/// that an anchor reads for the text before and after it.
const contextSpan = 64

/// What the plugin knows about the place of one thread.
interface CommentItem {
  /// The anchor with the text of the range at the time of its last
  /// change. Its positions can be old: `range` has the current ones.
  readonly anchor: CommentAnchor
  /// The range in the current document, or `null` for a detached thread.
  readonly range: CommentRange | null
}

/// The state of the comment plugin. Read it with `getCommentThreads`,
/// `commentThreadsAt` and `getActiveCommentThread`.
export interface CommentState {
  /// The threads of the store at the time of the last sync.
  readonly threads: readonly CommentThread[]
  /// The place of each thread, by the ID of the thread.
  readonly items: ReadonlyMap<string, CommentItem>
  /// The ID of the active thread, or `null`.
  readonly active: string | null
  /// It increases when a change of the user moves an anchor or changes
  /// its text. The plugin then writes the anchors to the store.
  readonly revision: number
  /// The decorations that mark the ranges.
  readonly decorations: DecorationSet
}

/// The actions that a transaction can give to the plugin.
export type CommentAction =
  /// Take the threads of the store.
  | { type: 'sync'; threads: readonly CommentThread[] }
  /// Set the active thread.
  | { type: 'activate'; id: string | null }

/// The plugin key for the state of the comment plugin.
export const commentPluginKey = new PluginKey<CommentState>('MILKDOWN_COMMENT')

/// Map `range` through `mapping`. `touched` is `true` when a step
/// changed content in the range or next to it, so the text of the anchor
/// can be different.
function mapRange(range: CommentRange, mapping: Mapping) {
  let { from, to } = range
  let touched = false
  for (const map of mapping.maps) {
    map.forEach((start, end) => {
      if (start <= to + contextSpan && end >= from - contextSpan) touched = true
    })
    from = map.map(from, 1)
    to = Math.max(from, map.map(to, -1))
  }
  return { from, to, touched }
}

/// Move the place of each thread through a change of the document.
function follow(state: CommentState, tr: Transaction, doc: Node): CommentState {
  let changed = false
  const items = new Map<string, CommentItem>()
  for (const [id, item] of state.items) {
    if (!item.range) {
      items.set(id, item)
      continue
    }
    const { from, to, touched } = mapRange(item.range, tr.mapping)
    let next: CommentItem
    if (from === item.range.from && to === item.range.to && !touched) {
      next = item
    } else {
      const range = { from, to }
      const isNode = item.anchor.type === 'node'
      const anchor =
        isNode && anchorNodeAt(doc, range) !== item.anchor.node
          ? null
          : touched
            ? createAnchor(doc, range)
            : item.anchor
      next = anchor
        ? { anchor, range }
        : // The content is not in the document now. The anchor keeps its
          // text, and the position where the content was.
          { anchor: { ...item.anchor, from, to: from }, range: null }
      changed = true
    }
    items.set(id, next)
  }
  if (!changed) return state
  // A change that the shared document already has moves the anchors of
  // each peer. Only the peer that made the change writes them.
  const revision = isSyncedChain(tr) ? state.revision : state.revision + 1
  return { ...state, items, revision }
}

/// Take the threads of the store. A thread that the plugin already
/// follows keeps its place. A new thread gets its place from its anchor.
function reconcile(
  state: CommentState,
  threads: readonly CommentThread[],
  doc: Node
): CommentState {
  if (threads === state.threads) return state
  const items = new Map<string, CommentItem>()
  for (const thread of threads)
    items.set(
      thread.id,
      state.items.get(thread.id) ?? {
        anchor: thread.anchor,
        range: resolveAnchor(doc, thread.anchor),
      }
    )
  const active = state.active != null && items.has(state.active)
  return { ...state, threads, items, active: active ? state.active : null }
}

/// Make the decorations for the ranges of the threads.
function decorate(
  state: Omit<CommentState, 'decorations'>,
  doc: Node,
  showResolved: boolean
): DecorationSet {
  const decorations: Decoration[] = []
  for (const thread of state.threads) {
    const item = state.items.get(thread.id)
    if (!item?.range) continue
    if (thread.resolved && !showResolved) continue
    const classes = ['milkdown-comment']
    if (thread.resolved) classes.push('milkdown-comment-resolved')
    if (thread.id === state.active) classes.push('milkdown-comment-active')
    const attrs = {
      class: classes.join(' '),
      'data-comment-thread': thread.id,
    }
    const { from, to } = item.range
    decorations.push(
      item.anchor.type === 'node'
        ? Decoration.node(from, to, attrs)
        : Decoration.inline(from, to, attrs)
    )
  }
  return DecorationSet.create(doc, decorations)
}

/// Make the ProseMirror plugin. The state of the threads is in the
/// plugin state, so each editor has its own.
function createCommentPlugin(config: CommentConfig) {
  const { store, showResolved, anchorUpdateDelay } = config

  const withDecorations = (
    state: Omit<CommentState, 'decorations'>,
    doc: Node
  ): CommentState => ({
    ...state,
    decorations: decorate(state, doc, showResolved),
  })

  return new Plugin<CommentState>({
    key: commentPluginKey,
    state: {
      init: (_, { doc }) => {
        const empty: CommentState = {
          threads: [],
          items: new Map(),
          active: null,
          revision: 0,
          decorations: DecorationSet.empty,
        }
        return withDecorations(reconcile(empty, store.list(), doc), doc)
      },
      apply: (tr, value, _, newState) => {
        const { doc } = newState
        let next = value
        if (tr.docChanged) next = follow(next, tr, doc)

        const action = tr.getMeta(commentPluginKey) as CommentAction | undefined
        if (action?.type === 'sync') next = reconcile(next, action.threads, doc)
        else if (action?.type === 'activate') {
          const id =
            action.id != null && next.items.has(action.id) ? action.id : null
          if (id !== next.active) next = { ...next, active: id }
        }

        if (next === value)
          return tr.docChanged
            ? {
                ...value,
                decorations: value.decorations.map(tr.mapping, tr.doc),
              }
            : value
        return withDecorations(next, doc)
      },
    },
    props: {
      decorations: (state) => commentPluginKey.getState(state)?.decorations,
    },
    view: (view) => {
      const sync = () => {
        if (view.isDestroyed) return
        const threads = store.list()
        if (commentPluginKey.getState(view.state)?.threads === threads) return
        const action: CommentAction = { type: 'sync', threads }
        view.dispatch(view.state.tr.setMeta(commentPluginKey, action))
      }
      const unsubscribe = store.subscribe(sync)

      // Write the anchors that a change of the user moved or changed.
      let timer: ReturnType<typeof setTimeout> | undefined
      const flush = () => {
        timer = undefined
        const state = commentPluginKey.getState(view.state)
        if (!state) return
        for (const thread of store.list()) {
          const item = state.items.get(thread.id)
          if (!item?.range) continue
          const anchor = { ...item.anchor, ...item.range }
          if (!sameAnchor(anchor, thread.anchor))
            store.updateAnchor(thread.id, anchor)
        }
      }

      return {
        update: (view, prev) => {
          const state = commentPluginKey.getState(view.state)
          const before = commentPluginKey.getState(prev)
          if (!state || state.revision === before?.revision) return
          if (timer !== undefined) clearTimeout(timer)
          timer = setTimeout(flush, anchorUpdateDelay)
        },
        destroy: () => {
          unsubscribe()
          if (timer === undefined) return
          clearTimeout(timer)
          flush()
        },
      }
    },
  })
}

/// The ProseMirror plugin that follows the threads of the store through
/// each change of the document, and marks their ranges with decorations.
///
/// The range of a thread has the class `milkdown-comment` and the
/// attribute `data-comment-thread` with the ID of the thread. The active
/// thread also has the class `milkdown-comment-active`, and a resolved
/// thread the class `milkdown-comment-resolved`. The plugin has no
/// styles.
export const commentPlugin = $prose((ctx) =>
  createCommentPlugin(ctx.get(commentConfig.key))
)

withMeta(commentPlugin, {
  target: 'comment',
  group: 'Comment',
})

/// Get each thread with its range in the document of `state`, in the
/// order of the store. Returns an empty list when the state does not
/// have the comment plugin.
export function getCommentThreads(state: EditorState): CommentThreadView[] {
  const value = commentPluginKey.getState(state)
  if (!value) return []
  return value.threads.map((thread) => ({
    thread,
    range: value.items.get(thread.id)?.range ?? null,
  }))
}

/// Get the threads whose range has the position `pos`, also at its
/// edges.
export function commentThreadsAt(
  state: EditorState,
  pos: number
): CommentThreadView[] {
  return getCommentThreads(state).filter(
    ({ range }) => !!range && range.from <= pos && pos <= range.to
  )
}

/// Get the ID of the active thread, or `null`.
export function getActiveCommentThread(state: EditorState): string | null {
  return commentPluginKey.getState(state)?.active ?? null
}
