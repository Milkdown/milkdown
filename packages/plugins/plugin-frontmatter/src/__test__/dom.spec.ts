import type { Ctx } from '@milkdown/ctx'

import { DOMParser, DOMSerializer } from '@milkdown/prose/model'
import { describe, expect, it } from 'vitest'

import { remarkFrontmatterPlugin } from '..'
import { docOf, markdownOf, viewOf, withEditor } from './test-utils'

const options = {
  config: (ctx: Ctx) =>
    ctx.set(remarkFrontmatterPlugin.options.key, ['yaml', 'toml']),
}

// A paste of HTML and a drag go through the DOM: the nodes are written as
// elements and read again.
function throughDom(markdown: string) {
  return withEditor(
    markdown,
    (editor) => {
      const { doc, schema } = viewOf(editor).state
      const dom = document.createElement('div')
      dom.appendChild(
        DOMSerializer.fromSchema(schema).serializeFragment(doc.content)
      )
      const read = DOMParser.fromSchema(schema).parse(dom)
      return { html: dom.innerHTML, before: doc.toJSON(), after: read.toJSON() }
    },
    options
  )
}

describe('frontmatter in the DOM', () => {
  it('writes a pre with the type and the format', async () => {
    const { html } = await throughDom('---\na: 1\n---\n\nb\n')
    expect(html).toBe(
      '<pre data-type="frontmatter" data-format="yaml"><code>a: 1</code></pre><p>b</p>'
    )
  })

  it.each([
    ['yaml', '---\na: 1\n---\n\nb\n'],
    ['toml', '+++\na = 1\n+++\n\nb\n'],
    ['white space', '---\n  a:   1  \n\n\n\tb: [\n    c ]\n---\n\nd\n'],
    ['an empty frontmatter', '---\n---\n\nb\n'],
  ])('reads %s as the node it was', async (_name, markdown) => {
    const { before, after } = await throughDom(markdown)
    expect(after).toEqual(before)
    expect(JSON.stringify(after)).toContain('"frontmatter"')
  })

  it('leaves a code block to commonmark', async () => {
    const { before, after } = await throughDom('```yaml\na: 1\n```\n')
    expect(after).toEqual(before)
    expect(JSON.stringify(after)).toContain('"code_block"')
  })

  it('reads a frontmatter with no format as yaml', async () => {
    const result = await withEditor('', (editor) => {
      const { schema } = viewOf(editor).state
      const dom = document.createElement('div')
      dom.innerHTML =
        '<pre data-type="frontmatter"><code>a:  1\n  b</code></pre><p>c</p>'
      return DOMParser.fromSchema(schema).parse(dom).toJSON()
    })
    expect(result.content[0]).toEqual({
      type: 'frontmatter',
      attrs: { format: 'yaml' },
      content: [{ type: 'text', text: 'a:  1\n  b' }],
    })
  })

  // Read `html` in an editor that reads only yaml, and write it.
  const readHtml = (html: string, config?: (ctx: Ctx) => void) =>
    withEditor(
      '',
      (editor) => {
        const view = viewOf(editor)
        const dom = document.createElement('div')
        dom.innerHTML = html
        const doc = DOMParser.fromSchema(view.state.schema).parse(dom)
        view.dispatch(
          view.state.tr.replaceWith(0, view.state.doc.content.size, doc.content)
        )
        return { doc: docOf(editor), markdown: markdownOf(editor) }
      },
      { config }
    )

  it('reads a format that the editor does not read as a code block', async () => {
    const html =
      '<pre data-type="frontmatter" data-format="toml"><code>a = 1</code></pre><p>c</p>'
    expect(await readHtml(html)).toEqual({
      doc: 'doc(code_block("a = 1"), paragraph("c"))',
      markdown: '```\na = 1\n```\n\nc\n',
    })
  })

  it('reads no format as yaml only when the editor reads yaml', async () => {
    const html = '<pre data-type="frontmatter"><code>a = 1</code></pre><p>c</p>'
    const tomlOnly = (ctx: Ctx) =>
      ctx.set(remarkFrontmatterPlugin.options.key, 'toml')
    expect(await readHtml(html)).toEqual({
      doc: 'doc(frontmatter("a = 1"), paragraph("c"))',
      markdown: '---\na = 1\n---\n\nc\n',
    })
    expect(await readHtml(html, tomlOnly)).toEqual({
      doc: 'doc(code_block("a = 1"), paragraph("c"))',
      markdown: '```\na = 1\n```\n\nc\n',
    })
  })
})
