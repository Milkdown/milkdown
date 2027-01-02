import type {
  Comment,
  CommentAnchor,
  CommentRange,
  CommentRangeCodec,
  CommentStore,
  CommentThread,
} from '@milkdown/plugin-comment'
import type { EditorState } from '@milkdown/prose/state'
import type { Doc, RelativePosition, Transaction, XmlFragment } from 'yjs'

import {
  absolutePositionToRelativePosition,
  ySyncPluginKey,
} from 'y-prosemirror'
import {
  Array as YArray,
  createAbsolutePositionFromRelativePosition,
  getItem,
  isParentOf,
  Map as YMap,
  relativePositionToJSON,
  XmlText,
} from 'yjs'

import { readPeerPosition } from './awareness-guard'

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

/// The state of the sync plugin of `y-prosemirror`, when the editor is
/// connected to a shared document and shows it.
function syncOf(state: EditorState) {
  const sync = ySyncPluginKey.getState(state)
  if (!sync?.binding || sync.snapshot != null) return null
  return sync
}

/// Make a range codec for `@milkdown/plugin-comment` that writes a range
/// as relative positions of Yjs. With it, each peer has the same range
/// for a thread:
///
/// ```typescript
/// import { commentConfig } from '@milkdown/kit/plugin/comment'
/// import { yjsRangeCodec } from '@milkdown/kit/plugin/collab-comment'
///
/// ctx.update(commentConfig.key, (prev) => ({
///   ...prev,
///   rangeCodec: yjsRangeCodec(),
/// }))
/// ```
///
/// A relative position names a character of the shared document, so it
/// stays correct when a peer changes the content before it. The value
/// has two positions: the first character of the range and its last
/// character. Thus text that a peer types at an edge of the range stays
/// outside the range, as text of the user does.
///
/// While the editor is not connected, `encode` returns `undefined` and
/// `decode` returns `null`. The plugin then uses the text of the anchor.
export function yjsRangeCodec(): CommentRangeCodec {
  return {
    isReady: (state) => !!syncOf(state),
    encode: (state, { from, to }) => {
      const sync = syncOf(state)
      if (!sync || from >= to) return undefined
      const position = (pos: number) =>
        relativePositionToJSON(
          absolutePositionToRelativePosition(
            pos,
            sync.type,
            sync.binding.mapping
          )
        )
      try {
        return { from: position(from), last: position(to - 1) }
      } catch {
        // The binding does not have the current document yet.
        return undefined
      }
    },
    decode: (state, value): CommentRange | null => {
      const sync = syncOf(state)
      // Another client wrote the value.
      if (!sync || !isObject(value)) return null
      try {
        const first = readPeerPosition(value.from, sync.doc)
        const last = readPeerPosition(value.last, sync.doc)
        if (!first || !last) return null
        const position = (relative: RelativePosition) =>
          editorPosition(sync.doc, sync.type, relative, sync.binding.mapping)
        const from = position(first)
        const end = position(last)
        if (from == null || end == null) return null
        // The position of a deleted character is the position of the
        // content after it. The range ends after its last character
        // only when the document still has that character.
        const to = isDeleted(last, sync.doc) ? end : end + 1
        return { from, to: Math.max(from, to) }
      } catch {
        return null
      }
    },
  }
}

/// Whether the character of a relative position is deleted.
function isDeleted(relative: RelativePosition, doc: Doc): boolean {
  // A position with no character is the end of a node.
  return !!relative.item && getItem(doc.store, relative.item).deleted
}

/// The parts of a Yjs type and of its items that the function below
/// reads. `y-prosemirror` reads the same parts.
interface YItem {
  deleted: boolean
  right: YItem | null
  parent: YType
  content: { type: YType }
}

interface YType {
  _item: YItem | null
  _first: YItem | null
  _length: number
}

/// The position in the editor for a relative position of Yjs, or `null`
/// when the position is not in the fragment `root`.
///
/// It is `relativePositionToAbsolutePosition` of `y-prosemirror`, with
/// one difference. After an undo of a delete, Yjs keeps a link from the
/// deleted character to the new one, and `y-prosemirror` follows the
/// link. Only the client of the user who made the undo has the link, so
/// the position would not be the same for each peer. This function does
/// not follow the link: for each peer, the character is deleted.
function editorPosition(
  doc: Doc,
  root: XmlFragment,
  relative: RelativePosition,
  mapping: Map<unknown, unknown>
): number | null {
  const decoded = createAbsolutePositionFromRelativePosition(
    relative,
    doc,
    false
  )
  if (!decoded) return null
  const target = root as unknown as YType
  let type = decoded.type as unknown as YType
  if (type !== target && !isParentOf(root, decoded.type._item)) return null
  // Yjs removes the content of a deleted node from its memory, but not
  // in a client whose undo manager keeps that content. Thus a position
  // in a deleted node is a position for some peers only, and it is not
  // a position here.
  for (let node = type; node !== target && node._item; node = node._item.parent)
    if (node._item.deleted) return null

  /// The size in the editor of the node of an item.
  const sizeOf = (item: YItem) => {
    const child = item.content.type
    return child instanceof XmlText
      ? (child as unknown as YType)._length
      : (mapping.get(child) as { nodeSize: number }).nodeSize
  }

  let pos = 0
  if (type instanceof XmlText) {
    pos = decoded.index
  } else {
    let item = type._first
    for (let i = 0; i < type._length && i < decoded.index && item;) {
      if (!item.deleted) {
        i++
        pos += sizeOf(item)
      }
      item = item.right
    }
    // The position is in the node, after its start.
    pos += 1
  }
  while (type !== target && type._item) {
    const { parent } = type._item
    // The start of the parent node, then the nodes before this one.
    pos += 1
    for (let item = parent._first; item; item = item.right) {
      if (item.content.type === type) break
      if (!item.deleted) pos += sizeOf(item)
    }
    type = parent
  }
  return pos - 1
}

/// A store of `createYjsCommentStore`.
export interface YjsCommentStore extends CommentStore {
  /// Stop to observe the map. Call it when no editor uses the store.
  destroy: () => void
}

const isAuthor = (value: unknown) =>
  isObject(value) &&
  typeof value.id === 'string' &&
  typeof value.name === 'string'

const isComment = (value: unknown): value is Comment =>
  isObject(value) &&
  typeof value.id === 'string' &&
  typeof value.body === 'string' &&
  typeof value.createdAt === 'number' &&
  isAuthor(value.author)

const isPosition = (value: unknown): value is number =>
  Number.isInteger(value) && (value as number) >= 0

const isAnchor = (value: unknown): value is CommentAnchor =>
  isObject(value) &&
  (value.type === 'text' || value.type === 'node') &&
  (value.node === undefined || typeof value.node === 'string') &&
  isPosition(value.from) &&
  isPosition(value.to) &&
  value.from <= value.to &&
  isObject(value.quote) &&
  typeof value.quote.exact === 'string' &&
  typeof value.quote.prefix === 'string' &&
  typeof value.quote.suffix === 'string' &&
  (value.stable === undefined || isObject(value.stable))

/// Read one comment of a thread. Returns `null` for a value that is not
/// a comment.
function readComment(value: unknown): Comment | null {
  if (!(value instanceof YMap)) return null
  const comment = value.toJSON()
  return isComment(comment) ? comment : null
}

/// Read one thread of the map. Returns `null` for a value that is not a
/// thread, because another client wrote it.
function readThread(id: string, value: unknown): CommentThread | null {
  if (!(value instanceof YMap)) return null
  const anchor = value.get('anchor')
  const comments = value.get('comments')
  const createdAt = value.get('createdAt')
  if (!isAnchor(anchor) || !(comments instanceof YArray)) return null
  if (typeof createdAt !== 'number') return null
  return {
    id,
    anchor,
    resolved: value.get('resolved') === true,
    comments: comments
      .toArray()
      .map(readComment)
      .filter((comment) => comment !== null),
    createdAt,
  }
}

/// Make a store for `@milkdown/plugin-comment` that keeps the threads in
/// a map of a Yjs document, so that each peer of the document has the
/// same threads:
///
/// ```typescript
/// import { createYjsCommentStore } from '@milkdown/kit/plugin/collab-comment'
///
/// const store = createYjsCommentStore(doc.getMap('comments'))
/// ```
///
/// Each thread is a map, its comments are an array, and each comment is
/// a map. Thus two peers can add a comment to one thread at the same
/// time, and the thread has both comments. When two peers change the
/// text of one comment at the same time, one of the texts stays. The
/// threads are in the order of their time.
///
/// One transaction of Yjs can have a change of the threads and a change
/// of the content, for example an update of a peer after a connection
/// comes back. The editor must take the content first, so the store
/// calls its listeners in a microtask for such a transaction. For each
/// other transaction it calls them at once.
///
/// Use a map that is not in the scope of the undo manager of the
/// editor. The default undo manager of the collab service tracks only
/// the fragment of the content, so an undo does not remove a comment.
export function createYjsCommentStore(map: YMap<unknown>): YjsCommentStore {
  const listeners = new Set<() => void>()
  let cache: readonly CommentThread[] | null = null

  const read = (): readonly CommentThread[] => {
    const threads: CommentThread[] = []
    map.forEach((value, id) => {
      const thread = readThread(id, value)
      if (thread) threads.push(thread)
    })
    return threads.sort(
      (a, b) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)
    )
  }

  let destroyed = false
  let waiting = false
  const notify = () => {
    waiting = false
    if (destroyed) return
    for (const listener of listeners) listener()
  }
  /// Whether `transaction` changed only the map of the threads and the
  /// types in it.
  const onlyThreads = (transaction: Transaction) => {
    for (const changed of transaction.changed.keys()) {
      let type: { parent: unknown } | null = changed
      while (type && type !== map)
        type = type.parent as { parent: unknown } | null
      if (!type) return false
    }
    return true
  }
  const onChange = (_events: unknown, transaction: Transaction) => {
    cache = null
    // A transaction with no change of the content has nothing for the
    // editor to take first, so the listeners get it at once.
    if (onlyThreads(transaction)) {
      notify()
      return
    }
    if (waiting) return
    waiting = true
    queueMicrotask(notify)
  }
  map.observeDeep(onChange)

  const threadOf = (id: string) => {
    const value = map.get(id)
    return value instanceof YMap ? (value as YMap<unknown>) : undefined
  }
  const commentsOf = (id: string) => {
    const comments = threadOf(id)?.get('comments')
    return comments instanceof YArray
      ? (comments as YArray<unknown>)
      : undefined
  }
  const commentOf = (threadId: string, commentId: string) => {
    const comments = commentsOf(threadId)
    const index =
      comments
        ?.toArray()
        .findIndex(
          (item) => item instanceof YMap && item.get('id') === commentId
        ) ?? -1
    const comment = comments?.get(index)
    return comments && comment instanceof YMap
      ? { comments, index, comment: comment as YMap<unknown> }
      : undefined
  }
  const toMap = (comment: Comment) => new YMap<unknown>(Object.entries(comment))
  /// Run `change` as one transaction, so the listeners get one call.
  const transact = (change: () => void) => {
    if (map.doc) map.doc.transact(change)
    else change()
  }

  return {
    list: () => (cache ??= read()),
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    createThread: (thread) => {
      if (map.has(thread.id)) return
      transact(() => {
        const value = new YMap<unknown>()
        const comments = new YArray<unknown>()
        comments.push(thread.comments.map(toMap))
        value.set('anchor', thread.anchor)
        value.set('resolved', thread.resolved)
        value.set('createdAt', thread.createdAt)
        value.set('comments', comments)
        map.set(thread.id, value)
      })
    },
    removeThread: (id) => {
      if (map.has(id)) map.delete(id)
    },
    setResolved: (id, resolved) => {
      const thread = threadOf(id)
      if (thread && (thread.get('resolved') === true) !== resolved)
        thread.set('resolved', resolved)
    },
    addComment: (threadId, comment) => {
      const comments = commentsOf(threadId)
      if (comments && !commentOf(threadId, comment.id))
        comments.push([toMap(comment)])
    },
    updateComment: (threadId, commentId, body, editedAt) => {
      const found = commentOf(threadId, commentId)
      if (!found || found.comment.get('body') === body) return
      transact(() => {
        found.comment.set('body', body)
        found.comment.set('editedAt', editedAt)
      })
    },
    removeComment: (threadId, commentId) => {
      const found = commentOf(threadId, commentId)
      if (found) found.comments.delete(found.index)
    },
    updateAnchor: (id, anchor) => {
      threadOf(id)?.set('anchor', anchor)
    },
    destroy: () => {
      destroyed = true
      map.unobserveDeep(onChange)
      listeners.clear()
    },
  }
}
