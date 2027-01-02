import { commandsCtx } from '@milkdown/core'
import { history, undo } from '@milkdown/prose/history'
import { NodeSelection, TextSelection } from '@milkdown/prose/state'
import { $prose, callCommand } from '@milkdown/utils'
import { describe, expect, it, vi } from 'vitest'

import type { CommentThread } from '..'

import {
  addCommentThread,
  addCommentThreadCmd,
  commentThreadsAt,
  createMemoryCommentStore,
  getActiveCommentThread,
  getCommentThreads,
  removeCommentThreadCmd,
  replyToCommentThreadCmd,
  resolveCommentThreadCmd,
  setActiveCommentThreadCmd,
} from '..'
import { createAnchor } from '../anchor'
import { createEditor, rangeOf, texts } from './helpers'

const historyPlugin = $prose(() => history())

/// The elements that mark the range of a thread.
const marks = (root: Element) =>
  [...root.querySelectorAll('[data-comment-thread]')].map((element) => ({
    id: element.getAttribute('data-comment-thread'),
    text: element.textContent,
    classes: element.className,
  }))

describe('add a thread', () => {
  it('adds a thread on the selection', async () => {
    const { editor, view, store } = await createEditor('one two three', {
      author: { id: 'u1', name: 'Mirone' },
    })
    const { from, to } = rangeOf(view, 'two')
    view.dispatch(
      view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to))
    )
    const done = editor.action(
      callCommand(addCommentThreadCmd.key, { body: 'Why two?' })
    )

    expect(done).toBe(true)
    expect(store.list()).toMatchObject([
      {
        id: 'id2',
        resolved: false,
        anchor: { type: 'text', from, to, quote: { exact: 'two' } },
        comments: [
          { id: 'id1', body: 'Why two?', author: { id: 'u1', name: 'Mirone' } },
        ],
      },
    ])
    expect(texts(view)).toEqual({ id2: 'two' })
    expect(marks(view.dom)).toEqual([
      { id: 'id2', text: 'two', classes: 'milkdown-comment' },
    ])
  })

  it('does not change the document', async () => {
    const { editor, view } = await createEditor('one two three')
    const before = view.state.doc
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    expect(view.state.doc).toBe(before)
  })

  it('returns false for an empty selection or an empty comment', async () => {
    const { editor, view, store } = await createEditor('one two three')
    expect(
      editor.action(callCommand(addCommentThreadCmd.key, { body: 'note' }))
    ).toBe(false)
    expect(
      editor.action(
        callCommand(addCommentThreadCmd.key, {
          body: '  ',
          range: rangeOf(view, 'two'),
        })
      )
    ).toBe(false)
    expect(editor.action(callCommand(addCommentThreadCmd.key))).toBe(false)
    expect(store.list()).toEqual([])
  })

  it('does not add a thread in a dry run', async () => {
    const { editor, view, store } = await createEditor('one two three')
    const commands = editor.ctx.get(commandsCtx)
    const options = { body: 'note', range: rangeOf(view, 'two') }
    const command = commands.get(addCommentThreadCmd.key)(options)
    expect(command(view.state)).toBe(true)
    expect(store.list()).toEqual([])
  })

  it('adds a thread on a node with no text', async () => {
    const { editor, view, store } = await createEditor('text\n\n---\n\nmore')
    let pos = -1
    view.state.doc.forEach((node, offset) => {
      if (node.type.name === 'hr') pos = offset
    })
    view.dispatch(
      view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos))
    )
    editor.action(callCommand(addCommentThreadCmd.key, { body: 'Remove?' }))

    expect(store.list()[0]!.anchor).toMatchObject({ type: 'node', node: 'hr' })
    expect(getCommentThreads(view.state)[0]!.range).toEqual({
      from: pos,
      to: pos + 1,
    })
    expect(view.dom.querySelector('hr')?.className).toContain(
      'milkdown-comment'
    )
  })

  it('adds a thread in a read-only editor', async () => {
    const { editor, view, store } = await createEditor('one two three')
    view.setProps({ editable: () => false })
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    expect(store.list()).toHaveLength(1)
    expect(texts(view)).toEqual({ id2: 'two' })
  })

  it('lets two threads overlap', async () => {
    const { editor, view } = await createEditor('one two three')
    editor.action((ctx) => {
      addCommentThread(ctx, { body: 'a', range: rangeOf(view, 'one two') })
      addCommentThread(ctx, { body: 'b', range: rangeOf(view, 'two three') })
    })
    expect(texts(view)).toEqual({ id2: 'one two', id4: 'two three' })
    const at = commentThreadsAt(view.state, rangeOf(view, 'two').from + 1)
    expect(at.map(({ thread }) => thread.id)).toEqual(['id2', 'id4'])
  })
})

describe('follow the document', () => {
  it('moves a range with the text before it', async () => {
    const { editor, view } = await createEditor('one two three')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    view.dispatch(view.state.tr.insertText('zero ', 1))
    expect(texts(view)).toEqual({ id2: 'two' })
    expect(marks(view.dom)[0]!.text).toBe('two')
  })

  it('keeps text that a user types in the range, and not text at its edges', async () => {
    const { editor, view } = await createEditor('one two three')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    const { from } = rangeOf(view, 'two')
    view.dispatch(view.state.tr.insertText('X', from + 1))
    expect(texts(view)).toEqual({ id2: 'tXwo' })

    view.dispatch(view.state.tr.insertText('<', from))
    view.dispatch(view.state.tr.insertText('>', rangeOf(view, 'tXwo').to))
    expect(view.state.doc.textContent).toBe('one <tXwo> three')
    expect(texts(view)).toEqual({ id2: 'tXwo' })
  })

  it('detaches a thread when a user deletes its content', async () => {
    const { editor, view, store } = await createEditor('one two three')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    const { from, to } = rangeOf(view, ' two')
    view.dispatch(view.state.tr.delete(from, to))

    expect(texts(view)).toEqual({ id2: null })
    expect(marks(view.dom)).toEqual([])
    // The thread stays open in the store, with the text that it had.
    expect(store.list()).toMatchObject([
      { id: 'id2', resolved: false, anchor: { quote: { exact: 'two' } } },
    ])
  })

  it('detaches a thread on a node when the node is deleted', async () => {
    const { editor, view } = await createEditor('text\n\n---\n\nmore')
    let pos = -1
    view.state.doc.forEach((node, offset) => {
      if (node.type.name === 'hr') pos = offset
    })
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: { from: pos, to: pos + 1 } })
    )
    view.dispatch(view.state.tr.delete(pos, pos + 1))
    expect(texts(view)).toEqual({ id2: null })
  })
})

describe('the store', () => {
  const stored = (view: Parameters<typeof rangeOf>[0], text: string) =>
    ({
      id: 't1',
      anchor: createAnchor(view.state.doc, rangeOf(view, text))!,
      resolved: false,
      comments: [],
      createdAt: 1,
    }) satisfies CommentThread

  it('shows the threads that the store has when the editor starts', async () => {
    const quote = { exact: 'two', prefix: 'one ', suffix: ' three' }
    const store = createMemoryCommentStore([
      {
        id: 't1',
        // The positions are from an older document.
        anchor: { type: 'text', from: 40, to: 43, quote },
        resolved: false,
        comments: [],
        createdAt: 1,
      },
    ])
    const { view } = await createEditor('zero one two three', { store })
    expect(texts(view)).toEqual({ t1: 'two' })
  })

  it('takes a thread that another client adds, and drops one that it removes', async () => {
    const { view, store } = await createEditor('one two three')
    store.createThread(stored(view, 'three'))
    expect(texts(view)).toEqual({ t1: 'three' })

    store.removeThread('t1')
    expect(texts(view)).toEqual({})
    expect(marks(view.dom)).toEqual([])
  })

  it('hides the range of a resolved thread by default', async () => {
    const { editor, view, store } = await createEditor('one two three')
    store.createThread(stored(view, 'two'))
    editor.action(callCommand(resolveCommentThreadCmd.key, { thread: 't1' }))
    expect(store.list()[0]!.resolved).toBe(true)
    expect(marks(view.dom)).toEqual([])
    expect(texts(view)).toEqual({ t1: 'two' })

    editor.action(
      callCommand(resolveCommentThreadCmd.key, {
        thread: 't1',
        resolved: false,
      })
    )
    expect(marks(view.dom)).toHaveLength(1)
  })

  it('marks the range of a resolved thread with showResolved', async () => {
    const { view, store } = await createEditor('one two three', {
      showResolved: true,
    })
    store.createThread({ ...stored(view, 'two'), resolved: true })
    expect(marks(view.dom)[0]!.classes).toBe(
      'milkdown-comment milkdown-comment-resolved'
    )
  })

  it('writes the anchor after a change of the user, with a delay', async () => {
    vi.useFakeTimers()
    try {
      const { view, store } = await createEditor('one two three')
      store.createThread(stored(view, 'two'))
      const listener = vi.fn()
      store.subscribe(listener)

      view.dispatch(view.state.tr.insertText('zero ', 1))
      view.dispatch(
        view.state.tr.insertText('X', rangeOf(view, 'two').from + 1)
      )
      expect(listener).not.toHaveBeenCalled()

      vi.advanceTimersByTime(500)
      expect(listener).toHaveBeenCalledTimes(1)
      expect(store.list()[0]!.anchor).toEqual({
        type: 'text',
        ...rangeOf(view, 'tXwo'),
        quote: { exact: 'tXwo', prefix: 'zero one ', suffix: ' three' },
      })
      expect(texts(view)).toEqual({ t1: 'tXwo' })
    } finally {
      vi.useRealTimers()
    }
  })

  it('writes the anchors that wait when the editor is destroyed', async () => {
    const { editor, view, store } = await createEditor('one two three', {
      anchorUpdateDelay: 60000,
    })
    store.createThread(stored(view, 'two'))
    view.dispatch(view.state.tr.insertText('zero ', 1))
    await editor.destroy()
    expect(store.list()[0]!.anchor.from).toBe(10)
  })

  it('writes an anchor with an empty range for a thread that the user detached', async () => {
    vi.useFakeTimers()
    try {
      const { view, store } = await createEditor('one two three', {}, [
        historyPlugin,
      ])
      store.createThread(stored(view, 'two'))
      const { from, to } = rangeOf(view, 'two')
      view.dispatch(view.state.tr.delete(from, to))
      vi.advanceTimersByTime(500)
      expect(store.list()[0]).toMatchObject({
        resolved: false,
        anchor: { from, to: from, quote: { exact: 'two', prefix: 'one ' } },
      })

      // An undo puts the content back, and the store gets the range.
      undo(view.state, view.dispatch)
      vi.advanceTimersByTime(500)
      expect(store.list()[0]!.anchor).toMatchObject({ from, to })
    } finally {
      vi.useRealTimers()
    }
  })

  it('writes the text from before the deletes for a thread that the user deleted one character at a time', async () => {
    vi.useFakeTimers()
    try {
      const { view, store } = await createEditor('one two three')
      store.createThread(stored(view, 'two'))
      for (const text of ['two', 'tw', 't']) {
        const { to } = rangeOf(view, text)
        view.dispatch(view.state.tr.delete(to - 1, to))
      }
      vi.advanceTimersByTime(500)
      expect(store.list()[0]!.anchor).toMatchObject({
        from: 5,
        to: 5,
        quote: { exact: 'two' },
      })
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps a thread of the store detached when the same text is at another place', async () => {
    // The thread was on the second `two` of `two and two`, and a user
    // deleted that word.
    const quote = { exact: 'two', prefix: 'two and ', suffix: '' }
    const detached = () =>
      createMemoryCommentStore([
        {
          id: 't1',
          anchor: { type: 'text', from: 9, to: 9, quote },
          resolved: false,
          comments: [],
          createdAt: 1,
        },
      ])
    const gone = await createEditor('two and ', { store: detached() })
    expect(texts(gone.view)).toEqual({ t1: null })

    // The content is back at the place of the anchor.
    const back = await createEditor('two and two', { store: detached() })
    expect(getCommentThreads(back.view.state)[0]!.range).toEqual({
      from: 9,
      to: 12,
    })
  })

  it('gives each editor its own default store', async () => {
    const a = await createEditor('one two three')
    const b = await createEditor('one two three')
    a.editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(a.view, 'two') })
    )
    expect(a.store.list()).toHaveLength(1)
    expect(b.store.list()).toEqual([])
  })
})

describe('commands', () => {
  it('adds a reply, and returns false for an unknown thread', async () => {
    const { editor, view, store } = await createEditor('one two three')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'first', range: rangeOf(view, 'two') })
    )
    expect(
      editor.action(
        callCommand(replyToCommentThreadCmd.key, {
          thread: 'id2',
          body: 'second',
        })
      )
    ).toBe(true)
    expect(
      editor.action(
        callCommand(replyToCommentThreadCmd.key, { thread: 'none', body: 'x' })
      )
    ).toBe(false)
    expect(store.list()[0]!.comments.map((item) => item.body)).toEqual([
      'first',
      'second',
    ])
  })

  it('removes a thread', async () => {
    const { editor, view, store } = await createEditor('one two three')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'first', range: rangeOf(view, 'two') })
    )
    expect(editor.action(callCommand(removeCommentThreadCmd.key, 'none'))).toBe(
      false
    )
    expect(editor.action(callCommand(removeCommentThreadCmd.key, 'id2'))).toBe(
      true
    )
    expect(store.list()).toEqual([])
  })

  it('sets and clears the active thread', async () => {
    const { editor, view } = await createEditor('one two three')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'first', range: rangeOf(view, 'two') })
    )
    expect(
      editor.action(callCommand(setActiveCommentThreadCmd.key, 'none'))
    ).toBe(false)
    editor.action(callCommand(setActiveCommentThreadCmd.key, 'id2'))
    expect(getActiveCommentThread(view.state)).toBe('id2')
    expect(marks(view.dom)[0]!.classes).toBe(
      'milkdown-comment milkdown-comment-active'
    )

    editor.action(callCommand(setActiveCommentThreadCmd.key))
    expect(getActiveCommentThread(view.state)).toBeNull()
  })

  it('clears the active thread when the store removes it', async () => {
    const { editor, view, store } = await createEditor('one two three')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'first', range: rangeOf(view, 'two') })
    )
    editor.action(callCommand(setActiveCommentThreadCmd.key, 'id2'))
    store.removeThread('id2')
    expect(getActiveCommentThread(view.state)).toBeNull()
  })
})

describe('undo', () => {
  it('keeps the range of a thread through an undo of a change before it', async () => {
    const { editor, view } = await createEditor('one two three', {}, [
      historyPlugin,
    ])
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    view.dispatch(view.state.tr.insertText('zero ', 1))
    undo(view.state, view.dispatch)
    expect(view.state.doc.textContent).toBe('one two three')
    expect(texts(view)).toEqual({ id2: 'two' })
  })
})
