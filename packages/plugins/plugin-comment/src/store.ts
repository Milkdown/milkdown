import type { CommentStore, CommentThread } from './types'

/// Make a store that keeps the threads in memory. Use it for a single
/// user, for tests, or as an example for a store with a server.
///
/// `initial` gives the threads at the start, for example the threads
/// that the host loaded with the document. The store does not change
/// the given list or its threads.
export function createMemoryCommentStore(
  initial: readonly CommentThread[] = []
): CommentStore {
  let threads: readonly CommentThread[] = [...initial]
  const listeners = new Set<() => void>()

  const set = (next: readonly CommentThread[]) => {
    threads = next
    for (const listener of listeners) listener()
  }

  /// Replace the thread with the ID `id` by the result of `change`. When
  /// `change` returns the same thread, nothing changes.
  const update = (
    id: string,
    change: (thread: CommentThread) => CommentThread
  ) => {
    const index = threads.findIndex((thread) => thread.id === id)
    if (index < 0) return
    const thread = threads[index]!
    const next = change(thread)
    if (next === thread) return
    set(threads.map((item, i) => (i === index ? next : item)))
  }

  return {
    list: () => threads,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    createThread: (thread) => {
      if (threads.some((item) => item.id === thread.id)) return
      set([...threads, thread])
    },
    removeThread: (id) => {
      if (!threads.some((thread) => thread.id === id)) return
      set(threads.filter((thread) => thread.id !== id))
    },
    setResolved: (id, resolved) =>
      update(id, (thread) =>
        thread.resolved === resolved ? thread : { ...thread, resolved }
      ),
    addComment: (threadId, comment) =>
      update(threadId, (thread) =>
        thread.comments.some((item) => item.id === comment.id)
          ? thread
          : { ...thread, comments: [...thread.comments, comment] }
      ),
    updateComment: (threadId, commentId, body, editedAt) =>
      update(threadId, (thread) => {
        const comment = thread.comments.find((item) => item.id === commentId)
        if (!comment || comment.body === body) return thread
        return {
          ...thread,
          comments: thread.comments.map((item) =>
            item === comment ? { ...item, body, editedAt } : item
          ),
        }
      }),
    removeComment: (threadId, commentId) =>
      update(threadId, (thread) =>
        thread.comments.some((item) => item.id === commentId)
          ? {
              ...thread,
              comments: thread.comments.filter((item) => item.id !== commentId),
            }
          : thread
      ),
    updateAnchor: (id, anchor) =>
      update(id, (thread) => ({ ...thread, anchor })),
  }
}
