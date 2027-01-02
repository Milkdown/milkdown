import type { Node } from '@milkdown/prose/model'
import type { EditorState, Transaction } from '@milkdown/prose/state'

import { isSyncedChain } from '@milkdown/core'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { Decoration, DecorationSet } from '@milkdown/prose/view'
import { $prose } from '@milkdown/utils'

import type { CommentItem } from './follow'
import type {
  CommentAnchor,
  CommentConfig,
  CommentThread,
  CommentThreadView,
} from './types'

import { withMeta } from './__internal__/with-meta'
import { sameAnchor } from './anchor'
import { commentConfig } from './comment-config'
import { followItem, mappingOf, resolveStored } from './follow'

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
  /// The IDs of the threads that a change of the user detached, and that
  /// are still detached.
  readonly detached: ReadonlySet<string>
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

/// Make a check of the anchor that a thread has in the store. An anchor
/// of another client can have values that are not valid. Then the check
/// gives `false`, and the plugin writes a correct anchor.
const stored =
  (check: (anchor: CommentAnchor) => boolean) =>
  (thread: CommentThread): boolean => {
    try {
      return check(thread.anchor)
    } catch {
      return false
    }
  }

/// Move the place of each thread through a change of the document.
function follow(
  state: CommentState,
  tr: Transaction,
  oldDoc: Node,
  doc: Node
): CommentState {
  const { mapping, exact } = mappingOf(tr, oldDoc, doc)
  // A change that the shared document already has moves the anchors of
  // each peer. Only the peer that made the change writes them, and only
  // that peer reports a thread that the change detached.
  const local = !isSyncedChain(tr)

  let changed = false
  let moved = false
  let detached = state.detached
  const items = new Map<string, CommentItem>()
  for (const [id, item] of state.items) {
    let next: CommentItem
    try {
      next = followItem(item, oldDoc, doc, mapping, exact)
    } catch (error) {
      // An error here would stop the transaction. For a change of a peer,
      // the editor would then not get the change.
      console.error('[Milkdown]: Cannot follow a thread.', error)
      next = item.range ? { anchor: item.anchor, range: null } : item
    }
    items.set(id, next)
    if (next === item) continue
    changed = true
    if (next.range) moved = true
    if (!!next.range === !!item.range) continue
    const ids = new Set(detached)
    if (next.range) ids.delete(id)
    else if (local) {
      ids.add(id)
      // The plugin writes the anchor of a thread that the user detached.
      moved = true
    }
    detached = ids
  }
  if (!changed) return state
  const revision = local && moved ? state.revision + 1 : state.revision
  return { ...state, items, revision, detached }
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
  for (const thread of threads) {
    let item = state.items.get(thread.id)
    // A thread that never had a place here takes a new anchor of the
    // store, for example the anchor of an editor that removed its
    // content.
    try {
      if (item?.unplaced && !sameAnchor(item.anchor, thread.anchor))
        item = undefined
      item ??= resolveStored(thread.anchor, doc)
    } catch (error) {
      // An anchor of another client can have values that are not valid.
      // One bad thread must not stop the other threads.
      console.error('[Milkdown]: Cannot read the anchor of a thread.', error)
      item = state.items.get(thread.id) ?? {
        anchor: thread.anchor,
        range: null,
      }
    }
    items.set(thread.id, item)
  }
  const active = state.active != null && items.has(state.active)
  const detached = [...state.detached].filter((id) => items.has(id))
  return {
    ...state,
    threads,
    items,
    active: active ? state.active : null,
    detached:
      detached.length === state.detached.size
        ? state.detached
        : new Set(detached),
  }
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
  const { store, showResolved, anchorUpdateDelay, onDetach } = config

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
          detached: new Set(),
          decorations: DecorationSet.empty,
        }
        return withDecorations(reconcile(empty, store.list(), doc), doc)
      },
      apply: (tr, value, oldState, newState) => {
        const { doc } = newState
        let next = value
        if (tr.docChanged) next = follow(next, tr, oldState.doc, doc)

        const action = tr.getMeta(commentPluginKey) as CommentAction | undefined
        if (action?.type === 'sync') next = reconcile(next, action.threads, doc)
        else if (action?.type === 'activate') {
          const id =
            action.id != null && next.items.has(action.id) ? action.id : null
          if (id !== next.active) next = { ...next, active: id }
        }

        // The mapping of a transaction that replaces the full document
        // removes each decoration. Thus a change of the document makes
        // the decorations again from the ranges.
        if (next === value && !tr.docChanged) return value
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
          if (!item) continue
          if (!item.range) {
            // The user removed the content of the thread. An anchor with
            // an empty range keeps this fact, so an editor that opens
            // the document later does not put the thread on the same
            // text at another place. The anchor has the text from before
            // the deletes, for the case that the content comes back.
            const known = stored((anchor) => anchor.from === anchor.to)
            if (state.detached.has(thread.id) && !known(thread)) {
              const { from } = item.anchor
              store.updateAnchor(thread.id, {
                ...(item.before ?? item.anchor),
                from,
                to: from,
              })
            }
            continue
          }
          const anchor = { ...item.anchor, ...item.range }
          const same = stored((old) => sameAnchor(anchor, old))
          if (!same(thread)) store.updateAnchor(thread.id, anchor)
        }
      }

      // A listener can change the store, which dispatches a transaction.
      // Thus the call is not inside the update of the view.
      const reportDetached = (id: string) =>
        queueMicrotask(() => {
          if (view.isDestroyed) return
          const state = commentPluginKey.getState(view.state)
          const thread = state?.threads.find((item) => item.id === id)
          if (thread && state?.detached.has(id)) onDetach?.(thread)
        })

      return {
        update: (view, prev) => {
          const state = commentPluginKey.getState(view.state)
          const before = commentPluginKey.getState(prev)
          if (!state) return
          if (onDetach && state.detached !== before?.detached)
            for (const id of state.detached)
              if (!before?.detached.has(id)) reportDetached(id)
          if (state.revision === before?.revision) return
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
