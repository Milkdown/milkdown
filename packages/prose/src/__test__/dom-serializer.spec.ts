// @vitest-environment jsdom
import { expect, it, vi } from 'vitest'

import { Schema } from '../model'
import { createDOMSerializer } from '../toolkit'

const schema = new Schema({
  nodes: {
    doc: { content: 'list+' },
    list: {
      content: 'item+',
      toDOM: () => ['ul', 0],
      finishDOM: (dom: HTMLElement) => {
        dom.dataset.count = String(dom.children.length)
      },
    },
    item: { content: 'text*', toDOM: () => ['li', 0] },
    text: {},
  },
})

it('calls finishDOM after the content of the node is in the DOM', () => {
  const item = (text: string) => schema.node('item', null, schema.text(text))
  const doc = schema.node('doc', null, [
    schema.node('list', null, [item('a'), item('b')]),
  ])

  const root = document.createElement('div')
  const serializer = createDOMSerializer(schema)
  serializer.serializeFragment(doc.content, {}, root)
  const html = '<ul data-count="2"><li>a</li><li>b</li></ul>'
  expect(root.innerHTML).toBe(html)
  expect((serializer.serializeNode(doc.child(0)) as Element).outerHTML).toBe(
    html
  )
})

it('makes every node with the document of the options', () => {
  const doc = schema.node('doc', null, [
    schema.node('list', null, [schema.node('item', null, schema.text('a'))]),
  ])
  const other = document.implementation.createHTMLDocument()
  const serializer = createDOMSerializer(schema)

  // Without a global document, as in Node.
  vi.stubGlobal('document', undefined)
  vi.stubGlobal('window', undefined)
  try {
    const list = serializer.serializeNode(doc.child(0), { document: other })
    expect(list.ownerDocument).toBe(other)
    expect(list.firstChild!.ownerDocument).toBe(other)
    expect((list as Element).outerHTML).toBe(
      '<ul data-count="1"><li>a</li></ul>'
    )
    const fragment = serializer.serializeFragment(doc.content, {
      document: other,
    })
    expect(fragment.firstChild!.ownerDocument).toBe(other)
  } finally {
    vi.unstubAllGlobals()
  }
})

it('refuses an array from the attributes as a DOM spec', () => {
  const unsafe = new Schema({
    nodes: {
      doc: { content: 'box' },
      box: {
        attrs: { label: { default: '' } },
        toDOM: (node) => ['div', node.attrs.label],
        finishDOM: () => {},
      },
      text: {},
    },
  })
  const box = unsafe.node('box', { label: ['img', { onerror: 'alert(1)' }] })
  expect(() => createDOMSerializer(unsafe).serializeNode(box)).toThrow(
    /cross site scripting/
  )
})

it('refuses a content hole in a leaf node', () => {
  const invalid = new Schema({
    nodes: {
      doc: { content: 'leaf' },
      leaf: { toDOM: () => ['div', 0], finishDOM: () => {} },
      text: {},
    },
  })
  expect(() =>
    createDOMSerializer(invalid).serializeNode(invalid.node('leaf'))
  ).toThrow(/leaf node/)
})
