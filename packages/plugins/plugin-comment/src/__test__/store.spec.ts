import { describe, expect, it, vi } from 'vitest'

import type { CommentThread } from '..'

import { createMemoryCommentStore } from '..'

const thread = (id: string): CommentThread => ({
  id,
  anchor: {
    type: 'text',
    from: 1,
    to: 4,
    quote: { exact: 'abc', prefix: '', suffix: '' },
  },
  resolved: false,
  comments: [
    { id: 'c1', author: { id: 'u', name: 'U' }, body: 'one', createdAt: 1 },
  ],
  createdAt: 1,
})

describe('createMemoryCommentStore', () => {
  it('returns a new list after each change and keeps the old list', () => {
    const store = createMemoryCommentStore()
    const empty = store.list()
    store.createThread(thread('t1'))
    const one = store.list()
    expect(empty).toEqual([])
    expect(one.map((item) => item.id)).toEqual(['t1'])

    store.setResolved('t1', true)
    expect(one[0]!.resolved).toBe(false)
    expect(store.list()[0]!.resolved).toBe(true)
  })

  it('does not change the initial list', () => {
    const initial = [thread('t1')]
    const store = createMemoryCommentStore(initial)
    store.removeThread('t1')
    expect(initial).toHaveLength(1)
    expect(store.list()).toEqual([])
  })

  it('calls the listeners for a change, and not for a call that changes nothing', () => {
    const store = createMemoryCommentStore([thread('t1')])
    const listener = vi.fn()
    const remove = store.subscribe(listener)

    store.setResolved('t1', false)
    store.setResolved('unknown', true)
    store.removeThread('unknown')
    store.createThread(thread('t1'))
    store.updateComment('t1', 'c1', 'one', 2)
    store.removeComment('t1', 'unknown')
    expect(listener).not.toHaveBeenCalled()

    store.setResolved('t1', true)
    expect(listener).toHaveBeenCalledTimes(1)

    remove()
    store.setResolved('t1', false)
    expect(listener).toHaveBeenCalledTimes(1)
  })

  it('adds, changes and removes a comment', () => {
    const store = createMemoryCommentStore([thread('t1')])
    store.addComment('t1', {
      id: 'c2',
      author: { id: 'a', name: 'A', kind: 'agent' },
      body: 'two',
      createdAt: 2,
    })
    store.updateComment('t1', 'c1', 'changed', 3)
    expect(store.list()[0]!.comments).toMatchObject([
      { id: 'c1', body: 'changed', editedAt: 3 },
      { id: 'c2', body: 'two' },
    ])

    store.removeComment('t1', 'c1')
    expect(store.list()[0]!.comments.map((item) => item.id)).toEqual(['c2'])
  })
})
