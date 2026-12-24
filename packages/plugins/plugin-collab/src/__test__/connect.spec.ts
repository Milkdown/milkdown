import type { Editor } from '@milkdown/core'

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
} from 'vitest'
import {
  prosemirrorToYDoc,
  yXmlFragmentToProseMirrorRootNode,
} from 'y-prosemirror'
import { Doc } from 'yjs'

import { createEditor, serviceOf, syncDocs, textOf, viewOf } from './test-utils'

/// Make a doc whose fragment holds one paragraph with `text`.
function docWithText(editor: Editor, text: string) {
  const { schema } = viewOf(editor).state
  const node = schema.node('doc', null, [
    schema.node('paragraph', null, [schema.text(text)]),
  ])
  return prosemirrorToYDoc(node, 'prosemirror')
}

/// The text content of the fragment of `doc`.
function fragmentText(editor: Editor, doc: Doc) {
  const { schema } = viewOf(editor).state
  return yXmlFragmentToProseMirrorRootNode(
    doc.getXmlFragment('prosemirror'),
    schema
  ).textContent
}

function typeAtEnd(editor: Editor, text: string) {
  const view = viewOf(editor)
  view.dispatch(view.state.tr.insertText(text, view.state.doc.content.size - 1))
}

describe('connect and disconnect', () => {
  let editor: Editor

  beforeEach(async () => {
    editor = await createEditor()
  })

  afterEach(async () => {
    await editor.destroy()
  })

  it('connect returns the service on the first and the second call', () => {
    const service = serviceOf(editor).bindDoc(new Doc())
    expect(service.connect()).toBe(service)
    expect(service.connect()).toBe(service)
  })

  it('lets you chain calls after a second connect', () => {
    const service = serviceOf(editor).bindDoc(new Doc())
    expect(() => service.connect().connect().disconnect()).not.toThrow()
  })

  it('disconnect returns the service on the first and the second call', () => {
    const service = serviceOf(editor).bindDoc(new Doc())
    service.connect()
    expect(service.disconnect()).toBe(service)
    expect(service.disconnect()).toBe(service)
  })

  it('disconnect returns the service when it is not connected', () => {
    const service = serviceOf(editor).bindDoc(new Doc())
    expect(service.disconnect()).toBe(service)
  })

  it('shows the fragment content and sends local edits to a synced doc', () => {
    const local = docWithText(editor, 'Hello')
    const remote = new Doc()
    onTestFinished(syncDocs(local, remote))

    serviceOf(editor).bindDoc(local).connect()
    expect(textOf(editor)).toBe('Hello')

    typeAtEnd(editor, ' world')
    expect(textOf(editor)).toBe('Hello world')
    expect(fragmentText(editor, local)).toBe('Hello world')
    expect(fragmentText(editor, remote)).toBe('Hello world')
  })

  it('does not send local edits to the doc after disconnect', () => {
    const local = docWithText(editor, 'Hello')
    const service = serviceOf(editor).bindDoc(local).connect()
    expect(textOf(editor)).toBe('Hello')

    service.disconnect()
    typeAtEnd(editor, ' world')
    expect(textOf(editor)).toBe('Hello world')
    expect(fragmentText(editor, local)).toBe('Hello')
  })
})
