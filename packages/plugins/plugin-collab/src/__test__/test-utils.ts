import type { MilkdownPlugin } from '@milkdown/ctx'
import type { Doc } from 'yjs'

import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { onTestFinished } from 'vitest'
import { Awareness } from 'y-protocols/awareness'
import { applyUpdate, encodeStateAsUpdate } from 'yjs'

import { collab, collabServiceCtx } from '..'

/// Make an editor with commonmark and collab, and with `plugins`.
export async function createEditor(value = '', plugins: MilkdownPlugin[] = []) {
  const editor = Editor.make().config((ctx) => {
    ctx.set(defaultValueCtx, value)
  })
  editor.use(commonmark).use(collab).use(plugins)
  await editor.create()
  return editor
}

export const serviceOf = (editor: Editor) => editor.ctx.get(collabServiceCtx)
export const viewOf = (editor: Editor) => editor.ctx.get(editorViewCtx)
export const textOf = (editor: Editor) => viewOf(editor).state.doc.textContent

/// Make an awareness of `doc` and destroy it when the test is finished.
/// An awareness starts an interval timer, and `destroy` stops it.
/// Call it only inside a test.
export function createAwareness(doc: Doc) {
  const awareness = new Awareness(doc)
  onTestFinished(() => awareness.destroy())
  return awareness
}

/// Keep two docs in sync without a network provider.
/// Each update of one doc goes to the other doc at once.
/// Call the returned function to stop the sync.
export function syncDocs(a: Doc, b: Doc) {
  const origin = Symbol('syncDocs')
  applyUpdate(b, encodeStateAsUpdate(a), origin)
  applyUpdate(a, encodeStateAsUpdate(b), origin)

  const aToB = (update: Uint8Array, from: unknown) => {
    if (from !== origin) applyUpdate(b, update, origin)
  }
  const bToA = (update: Uint8Array, from: unknown) => {
    if (from !== origin) applyUpdate(a, update, origin)
  }
  a.on('update', aToB)
  b.on('update', bToA)

  return () => {
    a.off('update', aToB)
    b.off('update', bToA)
  }
}
