import { DOMParser, DOMSerializer } from '@milkdown/prose/model'
import { describe, expect, it } from 'vitest'

import { viewOf, withEditor } from './test-utils'

// A paste of text and a drag go through the DOM: the nodes are written
// as elements and read again.
function throughDom(markdown: string) {
  return withEditor(markdown, (editor) => {
    const { doc, schema } = viewOf(editor).state
    const dom = document.createElement('div')
    dom.appendChild(
      DOMSerializer.fromSchema(schema).serializeFragment(doc.content)
    )
    const read = DOMParser.fromSchema(schema).parse(dom)
    return { before: doc.toJSON(), after: read.toJSON() }
  })
}

describe('mdx nodes in the DOM', () => {
  it.each([
    ['statements', 'import { Chart } from "./chart"\n'],
    ['an expression between blocks', '{props.children}\n'],
    ['an expression in a line', 'a {1 + 1} b\n'],
    [
      'an element between blocks',
      '<Callout title="x">\n\ntext\n\n</Callout>\n',
    ],
    ['an element in a line', 'a <Kbd>Ctrl</Kbd> b\n'],
    ['spaces at the ends of an element in a line', 'a<Kbd> b </Kbd>c\n'],
    ['a space after a mark in an element', 'a <Kbd>x **b** </Kbd> c\n'],
    ['text that is not valid', 'a { b\n'],
  ])('reads %s as the node it was', async (_name, markdown) => {
    const { before, after } = await throughDom(markdown)
    expect(after).toEqual(before)
  })

  it('leaves a code block and inline code to commonmark', async () => {
    const { before, after } = await throughDom('```js\nlet a\n```\n\na `b` c\n')
    expect(after).toEqual(before)
    expect(JSON.stringify(after)).toContain('"code_block"')
    expect(JSON.stringify(after)).toContain('"inlineCode"')
  })
})
