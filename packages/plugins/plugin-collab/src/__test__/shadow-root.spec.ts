import type { EditorView } from '@milkdown/prose/view'

import { defaultValueCtx, Editor, rootCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { expect, onTestFinished, test, vi } from 'vitest'
import { ySyncPluginKey } from 'y-prosemirror'
import { Doc } from 'yjs'

import { collab } from '..'
import { createEditor, serviceOf, viewOf } from './test-utils'

/// Make an editor with its DOM in a shadow root, as a web component has
/// it, and connect it to `doc`.
async function createEditorInShadowRoot(doc: Doc) {
  const host = document.createElement('div')
  document.body.append(host)
  const root = document.createElement('div')
  host.attachShadow({ mode: 'open' }).append(root)

  const editor = Editor.make().config((ctx) => {
    ctx.set(rootCtx, root)
    ctx.set(defaultValueCtx, '')
  })
  editor.use(commonmark).use(collab)
  await editor.create()
  onTestFinished(async () => {
    await editor.destroy()
    host.remove()
  })
  serviceOf(editor).bindDoc(doc).connect()
  return editor
}

/// The check of `y-prosemirror` that tells if the cursor of the user is
/// in the visible part of the page. The binding runs it in a browser for
/// each change of a peer while the editor has the focus. `lib0` does not
/// take the test environment for a browser, so the test calls the check
/// itself.
function selectionInView(editor: Editor): boolean {
  const { binding } = ySyncPluginKey.getState(viewOf(editor).state) as {
    binding: { _isDomSelectionInView: () => boolean }
  }
  return binding._isDomSelectionInView()
}

/// Put the cursor of the user in the text of the editor.
function giveSelection(view: EditorView) {
  // The test environment does not keep a selection in a shadow tree, so
  // the root gives one.
  const text = view.dom.querySelector('p')!.firstChild!
  const selection = {
    anchorNode: text,
    anchorOffset: 2,
    focusNode: text,
    focusOffset: 2,
    rangeCount: 1,
  }
  Object.assign(view.root, { getSelection: () => selection })
  // The test environment has no layout, so a range has no rectangles.
  const rect = { top: 10, bottom: 20, left: 10, right: 20 }
  Object.assign(Range.prototype, {
    getClientRects: () => [rect],
    getBoundingClientRect: () => rect,
  })
  onTestFinished(() => {
    const prototype = Range.prototype as Partial<Range>
    delete prototype.getClientRects
    delete prototype.getBoundingClientRect
  })
}

test('the check of the cursor does not throw for an editor in a shadow root', async () => {
  const editor = await createEditorInShadowRoot(new Doc())
  const view = viewOf(editor)
  view.dispatch(view.state.tr.insertText('text'))
  expect(view.root).not.toBe(document)
  giveSelection(view)
  // A shadow root has no `createRange`. An error here stops the change
  // of a peer, and the editor does not get it.
  expect(() => selectionInView(editor)).not.toThrow()
  expect(selectionInView(editor)).toBe(true)
})

test('the check of the cursor works for an editor that connects before its host is in the page', async () => {
  const host = document.createElement('div')
  const root = document.createElement('div')
  host.attachShadow({ mode: 'open' }).append(root)
  const editor = Editor.make().config((ctx) => {
    ctx.set(rootCtx, root)
    ctx.set(defaultValueCtx, 'text')
  })
  editor.use(commonmark).use(collab)
  await editor.create()
  onTestFinished(async () => {
    await editor.destroy()
    host.remove()
  })
  const view = viewOf(editor)
  // ProseMirror gives the document as the root of a view that is not
  // in the page.
  expect(view.root).toBe(document)
  serviceOf(editor).bindDoc(new Doc()).connect()

  document.body.append(host)
  expect(view.root).not.toBe(document)
  view.dispatch(view.state.tr.insertText('text'))
  giveSelection(view)
  expect(() => selectionInView(editor)).not.toThrow()
  expect(selectionInView(editor)).toBe(true)
})

test('the check of the cursor is the one of the library for an editor in the document', async () => {
  // The class of the binding is not an export of the library. The first
  // editor gives its prototype.
  const first = await createEditor('text')
  onTestFinished(async () => {
    await first.destroy()
  })
  serviceOf(first).bindDoc(new Doc()).connect()
  const { binding } = ySyncPluginKey.getState(viewOf(first).state) as {
    binding: object
  }
  const library = vi
    .spyOn(
      Object.getPrototypeOf(binding) as {
        _isDomSelectionInView: () => boolean
      },
      '_isDomSelectionInView'
    )
    .mockReturnValue(true)
  onTestFinished(() => library.mockRestore())

  const editor = await createEditor('text')
  onTestFinished(async () => {
    await editor.destroy()
  })
  serviceOf(editor).bindDoc(new Doc()).connect()
  expect(viewOf(editor).root).toBe(document)
  expect(selectionInView(editor)).toBe(true)
  expect(library).toHaveBeenCalledTimes(1)
})
