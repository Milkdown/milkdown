// @vitest-environment jsdom
import { expect, it } from 'vitest'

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
