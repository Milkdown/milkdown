import { history, undo } from '@milkdown/prose/history'
import { $prose, replaceAll } from '@milkdown/utils'
import { describe, expect, it, vi } from 'vitest'

import type { CommentThread } from '..'

import { addCommentThread, getCommentThreads } from '..'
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
