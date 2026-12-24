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
  prosemirrorToYXmlFragment,
  undo,
  yUndoPluginKey,
  yXmlFragmentToProseMirrorRootNode,
} from 'y-prosemirror'
import { Doc, XmlElement, XmlFragment } from 'yjs'

import { createEditor, serviceOf, syncDocs, textOf, viewOf } from './test-utils'

const template = '# Title\n\nHello template'
const templateText = 'TitleHello template'

/// The text content of a fragment.
function textOfFragment(editor: Editor, fragment: XmlFragment) {
  const { schema } = viewOf(editor).state
  return yXmlFragmentToProseMirrorRootNode(fragment, schema).textContent
}

/// Fill a fragment with one paragraph with `text`.
function fillFragment(editor: Editor, fragment: XmlFragment, text: string) {
  const { schema } = viewOf(editor).state
  const node = schema.node('doc', null, [
    schema.node('paragraph', null, [schema.text(text)]),
  ])
  prosemirrorToYXmlFragment(node, fragment)
}

describe('applyTemplate', () => {
  let editor: Editor

  beforeEach(async () => {
    editor = await createEditor()
  })

  afterEach(async () => {
    await editor.destroy()
  })

  it('writes the template into the fragment of bindDoc', () => {
    const doc = new Doc()
    serviceOf(editor).bindDoc(doc).applyTemplate(template)
    expect(textOfFragment(editor, doc.getXmlFragment('prosemirror'))).toBe(
      templateText
    )
  })

  it('writes the template into a named root fragment only', () => {
    const doc = new Doc()
    const fileA = doc.getXmlFragment('file-a')
    const fileB = doc.getXmlFragment('file-b')
    fillFragment(editor, fileB, 'Other file')

    serviceOf(editor).bindXmlFragment(fileA).applyTemplate(template)

    expect(textOfFragment(editor, fileA)).toBe(templateText)
    expect(doc.getXmlFragment('prosemirror').length).toBe(0)
    expect(textOfFragment(editor, fileB)).toBe('Other file')
  })

  it('writes the template into a fragment in a Y.Map', () => {
    const doc = new Doc()
    const files = doc.getMap<XmlFragment>('files')
    files.set('file-a', new XmlFragment())
    files.set('file-b', new XmlFragment())
    const fileA = files.get('file-a')!
    const fileB = files.get('file-b')!
    fillFragment(editor, fileB, 'Other file')

    serviceOf(editor).bindXmlFragment(fileA).applyTemplate(template)

    expect(textOfFragment(editor, fileA)).toBe(templateText)
    expect(textOfFragment(editor, fileB)).toBe('Other file')
    expect(doc.getXmlFragment('prosemirror').length).toBe(0)
  })

  it('writes the template into a fragment that is not in a doc yet', () => {
    const fragment = new XmlFragment()
    serviceOf(editor).bindXmlFragment(fragment).applyTemplate(template)

    const doc = new Doc()
    doc.getMap<XmlFragment>('files').set('file-a', fragment)
    const attached = doc.getMap<XmlFragment>('files').get('file-a')!
    expect(textOfFragment(editor, attached)).toBe(templateText)
  })

  it('shows the template when it is applied before connect', () => {
    const doc = new Doc()
    serviceOf(editor).bindDoc(doc).applyTemplate(template).connect()
    expect(textOf(editor)).toBe(templateText)
  })

  it('shows the template when it is applied while connected', () => {
    const doc = new Doc()
    const fragment = doc.getXmlFragment('file-a')
    serviceOf(editor).bindXmlFragment(fragment).connect()
    serviceOf(editor).applyTemplate(template)
    expect(textOf(editor)).toBe(templateText)
    expect(textOfFragment(editor, fragment)).toBe(templateText)

    // The fragment was empty, so the selection stays at the start.
    const { selection } = viewOf(editor).state
    expect(selection.empty).toBe(true)
    expect(selection.from).toBe(1)
    expect(selection.$from.parent.textContent).toBe('Title')
    expect(selection.$from.parentOffset).toBe(0)
  })

  it('puts the selection at the end when the fragment had a node', () => {
    const doc = new Doc()
    const fragment = doc.getXmlFragment('prosemirror')
    fragment.insert(0, [new XmlElement('paragraph')])
    serviceOf(editor).bindXmlFragment(fragment).connect()
    serviceOf(editor).applyTemplate(template)
    expect(textOf(editor)).toBe(templateText)

    const { selection, doc: pmDoc } = viewOf(editor).state
    expect(selection.empty).toBe(true)
    expect(selection.$from.parentOffset).toBe(
      selection.$from.parent.content.size
    )
    expect(selection.$from.parent).toBe(pmDoc.lastChild)
  })

  it('sends the template to a synced doc', () => {
    const local = new Doc()
    const remote = new Doc()
    onTestFinished(syncDocs(local, remote))

    serviceOf(editor)
      .bindXmlFragment(local.getXmlFragment('file-a'))
      .connect()
      .applyTemplate(template)

    expect(textOfFragment(editor, remote.getXmlFragment('file-a'))).toBe(
      templateText
    )
    expect(remote.getXmlFragment('prosemirror').length).toBe(0)
  })

  it('skips a fragment that has text with the default condition', () => {
    const doc = new Doc()
    const fragment = doc.getXmlFragment('file-a')
    fillFragment(editor, fragment, 'Existing text')

    serviceOf(editor).bindXmlFragment(fragment).applyTemplate(template)

    expect(textOfFragment(editor, fragment)).toBe('Existing text')
  })

  it('uses a custom condition', () => {
    const doc = new Doc()
    const fragment = doc.getXmlFragment('file-a')
    fillFragment(editor, fragment, 'Existing text')
    const service = serviceOf(editor).bindXmlFragment(fragment)

    service.applyTemplate(template, () => false)
    expect(textOfFragment(editor, fragment)).toBe('Existing text')

    service.applyTemplate(template, (yDocNode, templateNode) => {
      expect(yDocNode.textContent).toBe('Existing text')
      expect(templateNode.textContent).toBe(templateText)
      return true
    })
    expect(textOfFragment(editor, fragment)).toBe(templateText)
  })

  it('makes one transaction and undo does not remove the template', () => {
    const doc = new Doc()
    const fragment = doc.getXmlFragment('file-a')
    fillFragment(editor, fragment, 'Old text')
    const service = serviceOf(editor).bindXmlFragment(fragment).connect()

    let transactions = 0
    const count = () => {
      transactions += 1
    }
    doc.on('afterTransaction', count)
    service.applyTemplate(template, () => true)
    doc.off('afterTransaction', count)

    expect(transactions).toBe(1)
    expect(textOf(editor)).toBe(templateText)

    const view = viewOf(editor)
    const { undoManager } = yUndoPluginKey.getState(view.state)!
    expect(undoManager.undoStack.length).toBe(0)
    undo(view.state)
    expect(textOf(editor)).toBe(templateText)
    expect(textOfFragment(editor, fragment)).toBe(templateText)
  })
})
