import type { Editor } from '@milkdown/core'
import type { MilkdownPlugin } from '@milkdown/ctx'

import {
  listener,
  listenerConfigCtx,
  listenerCtx,
} from '@milkdown/plugin-listener'
import { expect, it, onTestFinished } from 'vitest'
import { redo, undo } from 'y-prosemirror'
import { Doc } from 'yjs'

import { createEditor, serviceOf, syncDocs, viewOf } from './test-utils'

type Report = [markdown: string, origins: readonly (string | undefined)[]]

async function createPeer() {
  const doc = new Doc()
  const reports: Report[] = []
  const record: MilkdownPlugin = (ctx) => () => {
    ctx.set(listenerConfigCtx, { debounce: 0 })
    ctx
      .get(listenerCtx)
      .markdownUpdated((_, markdown, __, { origins }) =>
        reports.push([markdown, origins])
      )
  }
  const editor = await createEditor('', [listener, record])
  onTestFinished(async () => {
    await editor.destroy()
    doc.destroy()
  })
  serviceOf(editor).bindDoc(doc)
  return { doc, editor, reports }
}

function type(editor: Editor, text: string) {
  const view = viewOf(editor)
  view.dispatch(view.state.tr.insertText(text, 1))
}

it('reports the changes of a peer and the undo of this editor, with the origin', async () => {
  const a = await createPeer()
  const b = await createPeer()
  serviceOf(a.editor).applyTemplate('Hello').connect()
  onTestFinished(syncDocs(a.doc, b.doc))
  serviceOf(b.editor).connect()
  expect(a.reports).toEqual([['Hello\n', ['remote']]])
  expect(b.reports).toEqual([['Hello\n', ['remote']]])

  type(a.editor, 'A')
  expect(a.reports.at(-1)).toEqual(['AHello\n', [undefined]])
  expect(b.reports.at(-1)).toEqual(['AHello\n', ['remote']])

  undo(viewOf(a.editor).state)
  expect(a.reports.at(-1)).toEqual(['Hello\n', ['history']])
  expect(b.reports.at(-1)).toEqual(['Hello\n', ['remote']])

  redo(viewOf(a.editor).state)
  expect(a.reports.at(-1)).toEqual(['AHello\n', ['history']])
  expect(b.reports.at(-1)).toEqual(['AHello\n', ['remote']])
  expect(a.reports).toHaveLength(4)
  expect(b.reports).toHaveLength(4)
})
