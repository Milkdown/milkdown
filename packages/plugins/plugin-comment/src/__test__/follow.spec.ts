import { history, undo } from '@milkdown/prose/history'
import { $prose, replaceAll } from '@milkdown/utils'
import { describe, expect, it, vi } from 'vitest'

import type { CommentThread } from '..'

import {
  addCommentThread,
  createMemoryCommentStore,
  getCommentThreads,
} from '..'
import { createEditor, rangeOf, texts } from './helpers'

const historyPlugin = $prose(() => history())

/// Let the microtasks run.
const tick = () => Promise.resolve()

/// Paragraphs that make a document much longer than the area in which
/// the plugin searches around a position.
const filler = Array.from(
  { length: 10 },
  (_, index) => `filler paragraph number ${index} with some words`
).join('\n\n')

describe('a transaction that replaces the full document', () => {
  it('keeps a thread in a long document when the two ends change', async () => {
    const middle = `one two three\n\n${filler}`
    const { editor, view } = await createEditor(`first\n\n${middle}\n\nlast`)
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    editor.action(replaceAll(`FIRST\n\n${middle}\n\nLAST`))
    expect(texts(view)).toEqual({ id2: 'two' })
    expect(getCommentThreads(view.state)[0]!.range).toEqual(
      rangeOf(view, 'two')
    )
  })

  it('keeps a thread when the new document has its content', async () => {
    const { editor, view } = await createEditor('one two three\n\nlast')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    editor.action(replaceAll('# Title\n\nzero one two three\n\nlast'))
    expect(texts(view)).toEqual({ id2: 'two' })
    expect(getCommentThreads(view.state)[0]!.range).toEqual(
      rangeOf(view, 'two')
    )
  })

  it('keeps a thread when the text before and after it changes in one replace', async () => {
    const { editor, view } = await createEditor('one two three')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    editor.action(replaceAll('ONE two THREE'))
    expect(texts(view)).toEqual({ id2: 'two' })
  })

  it('detaches a thread when the new document does not have its content', async () => {
    const { editor, view } = await createEditor('one two three')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    editor.action(replaceAll('other text'))
    expect(texts(view)).toEqual({ id2: null })
  })

  it('keeps a thread at its content when a replace adds the same words before it', async () => {
    const { editor, view } = await createEditor(
      'first\n\none two three\n\nlast'
    )
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    editor.action(
      replaceAll(
        `FIRST\n\none two WRONG\n\n${'x'.repeat(300)}\n\none two three\n\nLAST`
      )
    )
    const { from } = rangeOf(view, 'two three')
    expect(getCommentThreads(view.state)[0]!.range).toEqual({
      from,
      to: from + 3,
    })
  })

  it('detaches a thread when a replace removes its content and keeps the same word at another place', async () => {
    const { editor, view } = await createEditor('aa two bb two cc')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    editor.action(replaceAll('AA six bb two CC'))
    expect(texts(view)).toEqual({ id2: null })
  })

  it('does not move a thread to the same text at another place', async () => {
    const { editor, view } = await createEditor('one two three two')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    editor.action(replaceAll('one  three two'))
    expect(texts(view)).toEqual({ id2: null })
  })

  it('keeps the changed text of a thread when only a part of it changes', async () => {
    const { editor, view } = await createEditor('one two three four')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two three') })
    )
    editor.action(replaceAll('one two and three four'))
    expect(texts(view)).toEqual({ id2: 'two and three' })
  })

  it('keeps the changed text of a thread when the text before it changes too', async () => {
    const { editor, view } = await createEditor('one two three four')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two three') })
    )
    editor.action(replaceAll('ONE two and three four'))
    expect(texts(view)).toEqual({ id2: 'two and three' })
  })

  it('keeps the changed text of a thread when the text after it changes too', async () => {
    const { editor, view } = await createEditor('one two three four')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two three') })
    )
    editor.action(replaceAll('one two and three FOUR'))
    expect(texts(view)).toEqual({ id2: 'two and three' })
  })

  it('keeps the thread of the only image when another leaf node is in the document', async () => {
    const { editor, view } = await createEditor(
      'one ![alt](https://example.com/a.png) three\n\n---'
    )
    let pos = -1
    view.state.doc.descendants((node, at) => {
      if (node.type.name === 'image') pos = at
    })
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: { from: pos, to: pos + 1 } })
    )
    editor.action(
      replaceAll('ONE ![alt](https://example.com/a.png) THREE\n\n---')
    )
    expect(getCommentThreads(view.state)[0]!.range).toEqual({
      from: pos,
      to: pos + 1,
    })
  })

  it('keeps a thread that has an empty paragraph in it when the text around it changes', async () => {
    const { editor, view } = await createEditor('two\n\n<br />\n\nthree')
    const range = { from: 1, to: view.state.doc.content.size - 1 }
    editor.action((ctx) => addCommentThread(ctx, { body: 'note', range }))
    const before = texts(view).id2
    editor.action(replaceAll('BEFORE two\n\n<br />\n\nthree AFTER'))
    expect(texts(view)).toEqual({ id2: before })
  })

  it('finds the threads again in a new editor state', async () => {
    const { editor, view } = await createEditor('one two three')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    editor.action(replaceAll('zero one two three', true))
    expect(texts(view)).toEqual({ id2: 'two' })
  })
})

describe('a thread that has no place yet', () => {
  const stored = (): CommentThread => ({
    id: 't1',
    // The positions are from a long document.
    anchor: {
      type: 'text',
      from: 835,
      to: 838,
      quote: { exact: 'two', prefix: 'one ', suffix: ' three' },
    },
    resolved: false,
    comments: [],
    createdAt: 1,
  })

  it('gets its place when the document comes after the threads', async () => {
    const store = createMemoryCommentStore([stored()])
    const { editor, view } = await createEditor('', { store })
    expect(texts(view)).toEqual({ t1: null })

    editor.action(replaceAll('# Title\n\nzero one two three'))
    expect(texts(view)).toEqual({ t1: 'two' })
  })

  it('gets its place when a user types its content', async () => {
    const store = createMemoryCommentStore([stored()])
    const { view } = await createEditor('start', { store })
    view.dispatch(view.state.tr.insertText(' one two three', 6))
    expect(texts(view)).toEqual({ t1: 'two' })
  })

  it('does not get a place after another editor wrote that its content was removed', async () => {
    const store = createMemoryCommentStore([stored()])
    const { view } = await createEditor('start', { store })
    const { anchor } = stored()
    store.updateAnchor('t1', { ...anchor, from: 835, to: 835 })
    view.dispatch(view.state.tr.insertText(' one two three', 6))
    expect(texts(view)).toEqual({ t1: null })
  })

  it('keeps the other threads when the store gives an anchor that is not valid', async () => {
    const other = { ...stored(), id: 't2' }
    const store = createMemoryCommentStore([stored(), other])
    const { view } = await createEditor('start', { store })
    store.updateAnchor('t1', null as unknown as CommentThread['anchor'])
    view.dispatch(view.state.tr.insertText(' one two three', 6))
    expect(texts(view).t2).toBe('two')
  })

  it('does not get a place from a change that only deletes content', async () => {
    const store = createMemoryCommentStore([stored()])
    const { view } = await createEditor('one tXwo three', { store })
    const { from } = rangeOf(view, 'X')
    view.dispatch(view.state.tr.delete(1, 2))
    expect(texts(view)).toEqual({ t1: null })
    // The next insert finds the content that the delete made.
    view.dispatch(view.state.tr.delete(from - 1, from))
    view.dispatch(
      view.state.tr.insertText('!', view.state.doc.content.size - 1)
    )
    expect(texts(view)).toEqual({ t1: 'two' })
  })
})

describe('a thread that has no place yet, and the same word at another place', () => {
  it('does not go to a word with other text around it', async () => {
    const store = createMemoryCommentStore([
      {
        id: 't1',
        anchor: {
          type: 'text',
          from: 19,
          to: 22,
          quote: {
            exact: 'the',
            prefix: 'we should rewrite ',
            suffix: ' introduction',
          },
        },
        resolved: false,
        comments: [],
        createdAt: 1,
      },
    ])
    const { view } = await createEditor('start', { store })
    view.dispatch(view.state.tr.insertText(' with other words', 6))
    expect(texts(view)).toEqual({ t1: null })

    const { editor, view: loaded } = await createEditor(
      'the first line\n\nsome other text',
      { store }
    )
    expect(texts(loaded)).toEqual({ t1: null })
    editor.action(
      replaceAll('the first line\n\nwe should rewrite the introduction')
    )
    expect(getCommentThreads(loaded.state)[0]!.range).toEqual({
      from: 35,
      to: 38,
    })
  })
})

describe('a transaction that puts the content of a thread at another place', () => {
  it('keeps a thread when one step replaces its block', async () => {
    const onDetach = vi.fn()
    const { editor, view } = await createEditor('one two three\n\nlast', {
      onDetach,
    })
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    const { schema, doc } = view.state
    const block = schema.node('paragraph', null, [
      schema.text('one two three!'),
    ])
    view.dispatch(view.state.tr.replaceWith(0, doc.child(0).nodeSize, block))
    expect(view.state.doc.textContent).toBe('one two three!last')
    expect(texts(view)).toEqual({ id2: 'two' })
    await tick()
    expect(onDetach).not.toHaveBeenCalled()
  })

  it('keeps a thread when a transaction moves its block', async () => {
    const { editor, view } = await createEditor(
      'first\n\none two three\n\nlast'
    )
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    const { doc } = view.state
    const block = doc.child(1)
    const start = doc.child(0).nodeSize
    // Delete the block, then put it in at the end, as a drag does.
    const tr = view.state.tr.delete(start, start + block.nodeSize)
    view.dispatch(tr.insert(tr.doc.content.size, block))
    expect(view.state.doc.textContent).toBe('firstlastone two three')
    expect(texts(view)).toEqual({ id2: 'two' })
    expect(getCommentThreads(view.state)[0]!.range).toEqual(
      rangeOf(view, 'two')
    )
  })

  it('detaches a thread when the new block has its word with other text around it', async () => {
    const { editor, view } = await createEditor('rewrite the introduction')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'the') })
    )
    const { schema, doc } = view.state
    const block = schema.node('paragraph', null, [
      schema.text('Completely new text about other things'),
    ])
    view.dispatch(view.state.tr.replaceWith(0, doc.child(0).nodeSize, block))
    expect(texts(view)).toEqual({ id2: null })
  })

  it('detaches a thread when the new block does not have its content', async () => {
    const { editor, view } = await createEditor('one two three\n\nlast')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    const { schema, doc } = view.state
    const block = schema.node('paragraph', null, [schema.text('other text')])
    view.dispatch(view.state.tr.replaceWith(0, doc.child(0).nodeSize, block))
    expect(texts(view)).toEqual({ id2: null })
  })
})

describe('detached threads', () => {
  it('attaches a thread again when an undo puts its content back', async () => {
    const { editor, view } = await createEditor('one two three', {}, [
      historyPlugin,
    ])
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    const { from, to } = rangeOf(view, 'one two')
    view.dispatch(view.state.tr.delete(from, to))
    expect(texts(view)).toEqual({ id2: null })

    undo(view.state, view.dispatch)
    expect(view.state.doc.textContent).toBe('one two three')
    expect(texts(view)).toEqual({ id2: 'two' })
  })

  it('attaches a thread again when a user types its text at its place', async () => {
    const { editor, view } = await createEditor('one two three')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    const { from, to } = rangeOf(view, 'two')
    view.dispatch(view.state.tr.delete(from, to))
    view.dispatch(view.state.tr.insertText('two', from))
    expect(texts(view)).toEqual({ id2: 'two' })
  })

  it('does not attach a thread to the same text at another place', async () => {
    const long = 'x'.repeat(300)
    const { editor, view } = await createEditor(
      `one two three\n\n${long}\n\nend`
    )
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    const { from, to } = rangeOf(view, 'two')
    view.dispatch(view.state.tr.delete(from, to))
    view.dispatch(view.state.tr.insertText(' two', rangeOf(view, 'end').to))
    expect(texts(view)).toEqual({ id2: null })
  })

  it('attaches a thread again when an undo puts back many blocks', async () => {
    const { editor, view } = await createEditor(
      `one two three\n\n${filler}\n\nlast`,
      {},
      [historyPlugin]
    )
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    view.dispatch(view.state.tr.delete(0, rangeOf(view, 'number 9').to))
    expect(texts(view)).toEqual({ id2: null })

    undo(view.state, view.dispatch)
    expect(texts(view)).toEqual({ id2: 'two' })
    expect(getCommentThreads(view.state)[0]!.range).toEqual(
      rangeOf(view, 'two')
    )
  })

  it('does not attach a thread at the start of the document to letters in a word', async () => {
    const { editor, view } = await createEditor('the')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'the') })
    )
    view.dispatch(view.state.tr.delete(1, 4).insertText('other', 1))
    expect(texts(view)).toEqual({ id2: null })
  })

  it('moves a thread with a block whose full text is the text of the thread', async () => {
    const { editor, view } = await createEditor('first\n\ntwo\n\nlast')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    const { doc } = view.state
    const block = doc.child(1)
    const from = doc.child(0).nodeSize
    view.dispatch(
      view.state.tr
        .delete(from, from + block.nodeSize)
        .insert(doc.content.size - block.nodeSize, block)
    )
    expect(view.state.doc.lastChild!.textContent).toBe('two')
    expect(getCommentThreads(view.state)[0]!.range).toEqual(
      rangeOf(view, 'two')
    )
  })

  it('attaches a thread again after deletes from the middle of its text', async () => {
    const { editor, view } = await createEditor('one two three', {}, [
      historyPlugin,
    ])
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    // The deletes of `w`, then of `o`, then of `t`.
    const start = rangeOf(view, 'two').from
    for (const from of [start + 1, start + 1, start])
      view.dispatch(view.state.tr.delete(from, from + 1))
    expect(view.state.doc.textContent).toBe('one  three')
    expect(texts(view)).toEqual({ id2: null })

    while (view.state.doc.textContent !== 'one two three')
      if (!undo(view.state, view.dispatch)) break
    expect(texts(view)).toEqual({ id2: 'two' })
  })

  it('does not move a thread to the same text in another block when the user types a part of it', async () => {
    const { editor, view } = await createEditor(
      'one two three\n\none two three'
    )
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    const { from } = rangeOf(view, 'two')
    for (let to = from + 3; to > from; to--)
      view.dispatch(view.state.tr.delete(to - 1, to))
    expect(texts(view)).toEqual({ id2: null })

    view.dispatch(view.state.tr.insertText('t', from))
    expect(texts(view).id2).not.toBe('two')
  })

  it('does not attach a thread to the same word next to its place', async () => {
    const { editor, view } = await createEditor('the cat saw the dog')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: { from: 1, to: 4 } })
    )
    view.dispatch(view.state.tr.delete(1, 4))
    expect(texts(view)).toEqual({ id2: null })

    // The second `the` does not have the text around it of the first.
    view.dispatch(
      view.state.tr.insertText('!', view.state.doc.content.size - 1)
    )
    expect(view.state.doc.textContent).toBe(' cat saw the dog!')
    expect(texts(view)).toEqual({ id2: null })

    view.dispatch(view.state.tr.insertText('the', 1))
    expect(getCommentThreads(view.state)[0]!.range).toEqual({ from: 1, to: 4 })
  })

  it('attaches a thread again after a user deleted its text one character at a time', async () => {
    const { editor, view } = await createEditor('one two three', {}, [
      historyPlugin,
    ])
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    // Three presses of the backspace key.
    for (const text of ['two', 'tw', 't']) {
      const { to } = rangeOf(view, text)
      view.dispatch(view.state.tr.delete(to - 1, to))
    }
    expect(view.state.doc.textContent).toBe('one  three')
    expect(texts(view)).toEqual({ id2: null })

    undo(view.state, view.dispatch)
    expect(view.state.doc.textContent).toBe('one two three')
    expect(texts(view)).toEqual({ id2: 'two' })
  })

  it('keeps the smaller text when a user deletes a part of a thread', async () => {
    const { editor, view } = await createEditor('one two three four')
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two three') })
    )
    const { from, to } = rangeOf(view, ' three')
    view.dispatch(view.state.tr.delete(from, to))
    expect(texts(view)).toEqual({ id2: 'two' })
  })

  it('moves the place of a detached thread with the text before it', async () => {
    const { editor, view } = await createEditor('one two three', {}, [
      historyPlugin,
    ])
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    const { from, to } = rangeOf(view, 'two')
    view.dispatch(view.state.tr.delete(from, to))
    view.dispatch(
      view.state.tr.insertText('zero ', 1).setMeta('addToHistory', false)
    )
    undo(view.state, view.dispatch)
    expect(view.state.doc.textContent).toBe('zero one two three')
    expect(texts(view)).toEqual({ id2: 'two' })
  })

  it('calls onDetach one time for a thread that a change of the user detached', async () => {
    const onDetach = vi.fn<(thread: CommentThread) => void>()
    const { editor, view } = await createEditor('one two three', { onDetach })
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    const { from, to } = rangeOf(view, 'two')
    view.dispatch(view.state.tr.delete(from, to))
    expect(onDetach).not.toHaveBeenCalled()
    await tick()
    expect(onDetach).toHaveBeenCalledTimes(1)
    expect(onDetach.mock.calls[0]![0]).toMatchObject({
      id: 'id2',
      anchor: { quote: { exact: 'two' } },
    })

    view.dispatch(view.state.tr.insertText('more', 1))
    await tick()
    expect(onDetach).toHaveBeenCalledTimes(1)
  })

  it('does not call onDetach when the thread is attached again at once', async () => {
    const onDetach = vi.fn()
    const { editor, view } = await createEditor('one two three', { onDetach }, [
      historyPlugin,
    ])
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    const { from, to } = rangeOf(view, 'two')
    view.dispatch(view.state.tr.delete(from, to))
    undo(view.state, view.dispatch)
    await tick()
    expect(onDetach).not.toHaveBeenCalled()
  })

  it('lets onDetach resolve the thread', async () => {
    const { editor, view, store } = await createEditor('one two three', {
      onDetach: (thread) => store.setResolved(thread.id, true),
    })
    editor.action((ctx) =>
      addCommentThread(ctx, { body: 'note', range: rangeOf(view, 'two') })
    )
    const { from, to } = rangeOf(view, 'two')
    view.dispatch(view.state.tr.delete(from, to))
    await tick()
    expect(store.list()[0]!.resolved).toBe(true)
  })
})
