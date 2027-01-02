import type { Node } from '@milkdown/prose/model'
import type { EditorState, Transaction } from '@milkdown/prose/state'

import {
  isSyncedChain,
  remoteOrigin,
  transactionOriginMeta,
} from '@milkdown/core'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { Decoration, DecorationSet } from '@milkdown/prose/view'
import { $prose } from '@milkdown/utils'

import type { CommentItem, DecodeRange } from './follow'
import type {
  CommentAnchor,
  CommentConfig,
  CommentThread,
  CommentThreadView,
} from './types'

import { withMeta } from './__internal__/with-meta'
import { sameAnchor } from './anchor'
import { commentConfig } from './comment-config'
import {
  followItem,
  mappingOf,
  placeOf,
  resolveStored,
  samePlace,
} from './follow'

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
  /// With a range codec: the IDs of the threads that a change of the
  /// user moved or changed. The plugin then compares their place with
  /// the place that the anchor of the store gives.
  readonly pending: ReadonlySet<string>
  /// With a range codec: the IDs of the threads whose place in this
  /// editor is not the place that the anchor of the store gives. The
  /// plugin writes their anchors to the store.
  readonly dirty: ReadonlySet<string>
  /// With a range codec: the IDs of the pending and dirty threads whose
  /// place in this editor is a guess. A peer changed the document, the
  /// anchor of the store did not tell the new place, and the editor
  /// followed the change with a comparison of documents. When the store
  /// gets an anchor that tells the place, the editor takes that place.
  readonly guess: ReadonlySet<string>
  /// The decorations that mark the ranges.
  readonly decorations: DecorationSet
}

/// The actions that a transaction can give to the plugin.
export type CommentAction =
  /// Take the threads of the store.
  | { type: 'sync'; threads: readonly CommentThread[] }
  /// Set the active thread.
  | { type: 'activate'; id: string | null }
  /// The result of the comparison for the pending threads: the threads
  /// to write, and the threads with the place that the store gives.
  | {
      type: 'settled'
      dirty: readonly string[]
      clean: readonly string[]
      /// The threads that get the place of the store.
      adopt: readonly string[]
    }
  /// The plugin wrote the anchors of these threads to the store.
  | { type: 'written'; ids: readonly string[] }

/// The plugin key for the state of the comment plugin.
export const commentPluginKey = new PluginKey<CommentState>('MILKDOWN_COMMENT')

/// Make a check of the anchor that a thread has in the store. An anchor
/// of another client can have values that are not valid. Then the check
/// gives `false`, and the plugin writes a correct anchor.
const checkStored =
  (check: (anchor: CommentAnchor) => boolean) =>
  (thread: CommentThread): boolean => {
    try {
      return check(thread.anchor)
    } catch {
      return false
    }
  }

/// Whether a peer made the change of `tr`. An undo of a collaboration
/// binding also comes through the shared document, but the user of this
/// editor made it.
function isRemote(tr: Transaction): boolean {
  const root: Transaction = tr.getMeta('appendedTransaction') ?? tr
  return root.getMeta(transactionOriginMeta) === remoteOrigin
}

/// Call `run`, and return `fallback` when it throws. One thread with an
/// anchor that is not valid must not stop the other threads. In a
/// transaction, an error would stop the transaction: for a change of a
/// peer, the editor would then not get the change.
function guard<T>(run: () => T, fallback: T): T {
  try {
    return run()
  } catch (error) {
    console.error('[Milkdown]: Cannot find the place of a thread.', error)
    return fallback
  }
}

/// Remove the IDs that are not in `items`.
function keep(ids: ReadonlySet<string>, items: ReadonlyMap<string, unknown>) {
  const kept = [...ids].filter((id) => items.has(id))
  return kept.length === ids.size ? ids : new Set(kept)
}

/// Remove the IDs of the threads that are not in `items`, or that have
/// a range. A thread can get a range from an anchor of the store. When
/// the user removes its content again, it is a new detach.
function keepDetached(
  ids: ReadonlySet<string>,
  items: ReadonlyMap<string, CommentItem>
) {
  const kept = [...ids].filter((id) => items.get(id)?.range === null)
  return kept.length === ids.size ? ids : new Set(kept)
}

/// Move the place of each thread through a change of the document.
///
/// With a range codec (`decode`), a change of a peer gives each thread
/// the place that its anchor of the store gives. See `placeOf`. The
/// threads that wait for a write of this editor keep their own place.
///
/// `offline` is `true` while the range codec is not ready. The shared
/// document does not get a change of that time. A thread that such a
/// change moves does not wait for a write then: its place says nothing
/// about the shared document.
function follow(
  state: CommentState,
  tr: Transaction,
  oldDoc: Node,
  doc: Node,
  decode?: DecodeRange,
  offline = false
): CommentState {
  const { mapping, exact } = mappingOf(tr, oldDoc, doc)
  // A change that the shared document already has moves the anchors of
  // each peer. Only the peer that made the change writes them, and only
  // that peer reports a thread that the change detached.
  const local = decode ? !isRemote(tr) : !isSyncedChain(tr)
  const anchors = new Map(state.threads.map(({ id, anchor }) => [id, anchor]))

  let changed = false
  let moved = false
  const detached = new Set(state.detached)
  const pending = new Set(state.pending)
  const dirty = new Set(state.dirty)
  const guess = new Set(state.guess)
  const items = new Map<string, CommentItem>()
  for (const [id, item] of state.items) {
    const anchor = anchors.get(id)
    // The place that the anchor of the store gives. It is `item` when
    // the thread has that place already.
    const stored = () => {
      const place =
        decode && anchor
          ? guard(() => placeOf(anchor, doc, decode), undefined)
          : undefined
      return place && samePlace(place, item) ? item : place
    }
    const followed = () =>
      guard(
        () => followItem(item, oldDoc, doc, mapping, exact),
        item.range ? { anchor: item.anchor, range: null } : item
      )

    let next: CommentItem
    const waits = pending.has(id) || dirty.has(id)
    if (!decode || local) {
      // The editor of the user who made the change follows it: with
      // its steps, or for an undo through the collaboration binding
      // with a comparison of documents. It then compares the place with
      // the place that the anchor of the store gives.
      next = followed()
      // The user changed the content of the thread, so its place is not
      // a guess now.
      if (!samePlace(next, item)) {
        guess.delete(id)
        if (offline && waits) {
          pending.delete(id)
          dirty.delete(id)
          changed = true
        }
      }
    } else if (!waits) {
      // A change of a peer: the anchor of the store gives the place.
      const place = stored()
      next = place ?? followed()
      // The anchor does not tell the place, for example because two
      // peers made the content of a block again at the same time. The
      // peer who made the change writes a new anchor. When no anchor
      // comes, this editor writes the place that it found.
      if (!place && next.range && !pending.has(id)) {
        pending.add(id)
        guess.add(id)
        changed = true
      }
    } else {
      // The thread waits for a write of this editor, so its place is
      // not the place of the store. This editor follows the change of
      // the peer with a comparison of documents. When the peer changed
      // the content of the thread, that place is a guess. Then the
      // place of the store is better, if the store gives a range.
      next = followed()
      // A change before the thread moves its positions only. Then the
      // place of this editor is still correct, and the write stays.
      const sameContent =
        !!next.range === !!item.range &&
        next.anchor.quote.exact === item.anchor.quote.exact
      const place = sameContent ? undefined : stored()
      if (place?.range) {
        next = place
        pending.delete(id)
        dirty.delete(id)
        guess.delete(id)
      }
    }
    items.set(id, next)
    // A change of the user can make the value of an anchor not valid
    // when the place of its thread does not change: a collaboration
    // binding can make the content of a block again with new
    // identities. Thus the plugin compares each thread after it.
    if (decode && local && !pending.has(id)) {
      pending.add(id)
      changed = true
    }
    if (next === item) continue
    changed = true
    if (next.range) moved = true
    if (!!next.range === !!item.range) continue
    if (next.range) detached.delete(id)
    else if (local) {
      detached.add(id)
      // The plugin writes the anchor of a thread that the user detached.
      moved = true
    }
  }
  if (!changed) return state
  const revision = local && moved ? state.revision + 1 : state.revision
  return { ...state, items, revision, detached, pending, dirty, guess }
}

/// Take the threads of the store. A new thread gets its place from its
/// anchor.
///
/// A thread that the plugin already follows keeps its place. With a
/// range codec, a thread with a new anchor in the store gets the place
/// that the anchor gives, unless it waits for a write of this editor.
function reconcile(
  state: CommentState,
  threads: readonly CommentThread[],
  doc: Node,
  decode?: DecodeRange
): CommentState {
  if (threads === state.threads) return state
  const known = new Map(state.threads.map((thread) => [thread.id, thread]))
  const pending = new Set(state.pending)
  const dirty = new Set(state.dirty)
  const guess = new Set(state.guess)
  const items = new Map<string, CommentItem>()
  for (const thread of threads) {
    const { id, anchor } = thread
    const old = state.items.get(id)
    // A thread that never had a place here takes a new anchor of the
    // store, for example the anchor of an editor that removed its
    // content.
    const item = guard(
      () =>
        old?.unplaced && !sameAnchor(old.anchor, anchor) ? undefined : old,
      old
    )
    const before = known.get(id)
    const isNew =
      !item || !before || guard(() => !sameAnchor(before.anchor, anchor), true)
    // A thread that waits for a write of this editor keeps its place,
    // unless that place is a guess.
    const waits = (pending.has(id) || dirty.has(id)) && !state.guess.has(id)
    const stored =
      decode && isNew && !waits
        ? guard(() => placeOf(anchor, doc, decode), undefined)
        : undefined
    if (stored) for (const ids of [pending, dirty, guess]) ids.delete(id)
    // A peer wrote an anchor that does not tell the place in this
    // editor, for example because two peers wrote at the same time and
    // each made the content of a block again. This editor then writes
    // the place that it has.
    else if (decode && item?.range && before && isNew && !waits) {
      pending.add(id)
      guess.add(id)
    }
    items.set(
      id,
      stored
        ? item && samePlace(stored, item)
          ? item
          : stored
        : (item ??
            guard(() => resolveStored(anchor, doc), { anchor, range: null }))
    )
  }
  const active = state.active != null && items.has(state.active)
  return {
    ...state,
    threads,
    items,
    active: active ? state.active : null,
    detached: keepDetached(state.detached, items),
    pending: keep(pending, items),
    dirty: keep(dirty, items),
    guess: keep(guess, items),
  }
}

/// Take the result of the comparison for the pending threads.
function settle(
  state: CommentState,
  action: Extract<CommentAction, { type: 'settled' }>,
  doc: Node,
  decode?: DecodeRange
): CommentState {
  const pending = new Set(state.pending)
  const dirty = new Set(state.dirty)
  const guess = new Set(state.guess)
  const items = new Map(state.items)
  for (const id of action.clean) {
    pending.delete(id)
    // The store has the place of this editor, so a write that the
    // thread waited for from an earlier comparison has no use now.
    dirty.delete(id)
    guess.delete(id)
  }
  for (const id of action.dirty) {
    pending.delete(id)
    if (items.has(id)) dirty.add(id)
  }
  for (const id of action.adopt) {
    const thread = state.threads.find((candidate) => candidate.id === id)
    const stored =
      thread && decode
        ? guard(() => placeOf(thread.anchor, doc, decode), undefined)
        : undefined
    if (!stored) continue
    items.set(id, stored)
    for (const ids of [pending, dirty, guess]) ids.delete(id)
  }
  const detached = keepDetached(state.detached, items)
  return { ...state, items, pending, dirty, guess, detached }
}

/// The plugin wrote the anchors of the threads `ids`. Each of them now
/// gets the place that the anchor of the store gives, as the threads in
/// the editors of the peers do. The store can have the anchor of a peer
/// who wrote at the same time.
function written(
  state: CommentState,
  ids: readonly string[],
  doc: Node,
  decode?: DecodeRange
): CommentState {
  const dirty = new Set(state.dirty)
  const guess = new Set(state.guess)
  const items = new Map(state.items)
  for (const id of ids) {
    dirty.delete(id)
    guess.delete(id)
    const item = items.get(id)
    const thread = state.threads.find((candidate) => candidate.id === id)
    if (!item || !thread || !decode || state.pending.has(id)) continue
    const stored = guard(() => placeOf(thread.anchor, doc, decode), undefined)
    if (stored && !samePlace(stored, item)) items.set(id, stored)
  }
  const detached = keepDetached(state.detached, items)
  return { ...state, items, dirty, guess, detached }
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
  const { store, showResolved, anchorUpdateDelay, onDetach, rangeCodec } =
    config
  /// Whether the range codec can read and write for `state`. See
  /// `CommentRangeCodec.isReady`.
  const isReady = (state: EditorState): boolean =>
    !!rangeCodec && (rangeCodec.isReady?.(state) ?? true)
  /// Make the function that reads a value of the range codec for
  /// `state`. There is none while the codec is not ready. Then the
  /// plugin follows the changes as it does with no codec, and it marks
  /// no thread for a write.
  const decoder = (state: EditorState): DecodeRange | undefined =>
    rangeCodec && isReady(state)
      ? (value) => rangeCodec.decode(state, value)
      : undefined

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
      init: (_, instance) => {
        const { doc } = instance
        const empty: CommentState = {
          threads: [],
          items: new Map(),
          active: null,
          revision: 0,
          detached: new Set(),
          pending: new Set(),
          dirty: new Set(),
          guess: new Set(),
          decorations: DecorationSet.empty,
        }
        return withDecorations(
          reconcile(empty, store.list(), doc, decoder(instance)),
          doc
        )
      },
      apply: (tr, value, oldState, newState) => {
        const { doc } = newState
        let next = value
        // The new state does not have the fields of the plugins after
        // this one yet, such as the field of a collaboration binding.
        // The old state has them, and the binding is the same object.
        const decode = decoder(oldState)
        if (tr.docChanged)
          next = follow(
            next,
            tr,
            oldState.doc,
            doc,
            decode,
            !!rangeCodec && !decode
          )

        const action = tr.getMeta(commentPluginKey) as CommentAction | undefined
        if (action?.type === 'sync')
          next = reconcile(next, action.threads, doc, decode)
        else if (action?.type === 'activate') {
          const id =
            action.id != null && next.items.has(action.id) ? action.id : null
          if (id !== next.active) next = { ...next, active: id }
        } else if (action?.type === 'settled')
          next = settle(next, action, doc, decode)
        else if (action?.type === 'written')
          next = written(next, action.ids, doc, decode)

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

      const dispatch = (action: CommentAction) => {
        if (view.isDestroyed) return
        view.dispatch(view.state.tr.setMeta(commentPluginKey, action))
      }

      // Without a range codec: write the anchors that a change of the
      // user moved or changed.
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
            const known = checkStored((anchor) => anchor.from === anchor.to)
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
          const same = checkStored((old) => sameAnchor(anchor, old))
          if (!same(thread)) store.updateAnchor(thread.id, anchor)
        }
      }

      // With a range codec: compare the place of each pending thread
      // with the place that its anchor of the store gives. It runs in a
      // microtask, after the collaboration binding wrote the change of
      // the user to the shared document.
      let settling = false
      const compare = () => {
        settling = false
        const state = commentPluginKey.getState(view.state)
        const decode = decoder(view.state)
        if (view.isDestroyed || !state || !decode) return
        const dirty: string[] = []
        const clean: string[] = []
        const adopt: string[] = []
        for (const id of state.pending) {
          const item = state.items.get(id)
          const thread = state.threads.find((candidate) => candidate.id === id)
          const stored =
            item && thread
              ? guard(
                  () => placeOf(thread.anchor, view.state.doc, decode),
                  undefined
                )
              : undefined
          if (!item || !thread || (stored && samePlace(stored, item)))
            clean.push(id)
          // The place of this editor is a guess, and the store tells
          // the place now.
          else if (stored && state.guess.has(id)) adopt.push(id)
          // The store has another place, or its anchor does not tell
          // the place and needs a new value.
          else dirty.push(id)
        }
        dispatch({ type: 'settled', dirty, clean, adopt })
      }

      // With a range codec: write the anchors of the dirty threads.
      //
      // The editor of the user who made a change knows the place of a
      // thread, and writes it after `anchorUpdateDelay`. An editor that
      // only has a guess waits four times as long, so that the anchor
      // of the other editor comes first. `guesses` selects the threads
      // with a guess. `last` is `true` for the write at the end of the
      // view. The view does not take a transaction then.
      let writer: ReturnType<typeof setTimeout> | undefined
      let guesser: ReturnType<typeof setTimeout> | undefined
      const write = (guesses: boolean, last = false) => {
        if (guesses) guesser = undefined
        else writer = undefined
        const state = commentPluginKey.getState(view.state)
        // While the codec is not ready, the shared document does not
        // have the changes of this editor. Their anchors are not for
        // the other editors.
        if (!state || !rangeCodec || !isReady(view.state)) return
        const decode = decoder(view.state)
        const ids = [...state.dirty].filter(
          (id) => state.guess.has(id) === guesses
        )
        if (ids.length === 0) return
        for (const thread of store.list()) {
          const item = state.items.get(thread.id)
          if (!item || !ids.includes(thread.id)) continue
          // A peer wrote an anchor that tells the place, so this editor
          // does not write its guess.
          if (
            state.guess.has(thread.id) &&
            decode &&
            guard(
              () => placeOf(thread.anchor, view.state.doc, decode),
              undefined
            )
          )
            continue
          // For a detached thread, the anchor has the text from before
          // the deletes, for the case that the content comes back.
          const source = item.range ? item.anchor : (item.before ?? item.anchor)
          const { stable: _, ...bare } = {
            ...source,
            from: item.anchor.from,
            to: item.anchor.to,
          }
          if (!item.range) {
            // A thread that never had a place in this editor says
            // nothing about the document. For each other detached
            // thread, the user removed its content: an anchor with an
            // empty range tells the other editors.
            if (!item.unplaced && thread.anchor.from !== thread.anchor.to)
              store.updateAnchor(thread.id, { ...bare, to: bare.from })
            continue
          }
          const stable = rangeCodec.encode(view.state, item.range)
          const anchor = {
            ...bare,
            ...item.range,
            ...(stable === undefined ? {} : { stable }),
          }
          if (!sameAnchor(anchor, thread.anchor))
            store.updateAnchor(thread.id, anchor)
        }
        if (!last) dispatch({ type: 'written', ids })
      }

      // With a range codec: start the comparison and the writes for the
      // threads that wait for them. `before` is the state before the
      // change, or `undefined` to start them for each such thread.
      let ready = isReady(view.state)
      const schedule = (state: CommentState, before?: CommentState) => {
        if (state.pending.size > 0 && !settling) {
          settling = true
          queueMicrotask(compare)
        }
        if (
          before &&
          state.dirty === before.dirty &&
          state.guess === before.guess
        )
          return
        const ids = [...state.dirty]
        if (ids.some((id) => !state.guess.has(id))) {
          if (writer !== undefined) clearTimeout(writer)
          writer = setTimeout(() => write(false), anchorUpdateDelay)
        }
        // Each new guess gets the full delay, so that the anchor of the
        // editor that made the change comes first.
        const isGuess = (value: CommentState | undefined, id: string) =>
          !!value?.dirty.has(id) && value.guess.has(id)
        const guesses = ids.filter((id) => isGuess(state, id))
        if (
          guesses.length === 0 ||
          guesses.some((id) => !isGuess(before, id))
        ) {
          if (guesser !== undefined) clearTimeout(guesser)
          guesser =
            guesses.length > 0
              ? setTimeout(() => write(true), 4 * anchorUpdateDelay)
              : undefined
        }
      }
      // A view that starts with threads that wait, for example after
      // the editor connected again.
      const initial = commentPluginKey.getState(view.state)
      if (rangeCodec && ready && initial) schedule(initial)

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
          if (rangeCodec) {
            const wasReady = ready
            ready = isReady(view.state)
            // The editor is connected again: the writes that waited
            // start again.
            schedule(state, ready && !wasReady ? undefined : before)
            return
          }
          if (state.revision === before?.revision) return
          if (timer !== undefined) clearTimeout(timer)
          timer = setTimeout(flush, anchorUpdateDelay)
        },
        destroy: () => {
          unsubscribe()
          if (timer !== undefined) {
            clearTimeout(timer)
            flush()
          }
          // Only the places that this editor knows. A guess that is not
          // written says nothing that the other editors do not have.
          if (guesser !== undefined) clearTimeout(guesser)
          if (writer !== undefined) {
            clearTimeout(writer)
            write(false, true)
          }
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
