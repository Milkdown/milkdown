import type { Node as ProseNode } from '@milkdown/prose/model'

import {
  defaultValueCtx,
  Editor,
  parserCtx,
  schemaCtx,
  serializerCtx,
} from '@milkdown/core'
import {
  blockContainerTypes,
  commonmark,
  remarkPreserveEmptyLinePlugin,
} from '@milkdown/preset-commonmark'
import { gfm } from '@milkdown/preset-gfm'
import { describe, expect, it } from 'vitest'

import { mdx, mdxBlockContainer } from '..'
import { docOf, markdownOf, roundTrip, viewOf, withEditor } from './test-utils'

interface Json {
  type: string
  attrs?: Record<string, unknown>
  content?: Json[]
  text?: string
}

const p = (text?: string): Json =>
  text
    ? { type: 'paragraph', content: [{ type: 'text', text }] }
    : { type: 'paragraph' }
const item = (attrs: Record<string, unknown>, content: Json[]): Json => ({
  type: 'list_item',
  attrs,
  content,
})
const bullets = (spread: boolean, ...items: Json[][]): Json => ({
  type: 'bullet_list',
  attrs: { spread },
  content: items.map((content) => item({ spread }, content)),
})
const ordered = (spread: boolean, ...items: Json[][]): Json => ({
  type: 'ordered_list',
  attrs: { spread },
  content: items.map((content, index) =>
    item({ spread, label: `${index + 1}.`, listType: 'ordered' }, content)
  ),
})
const tasks = (spread: boolean, ...items: Json[][]): Json => ({
  type: 'bullet_list',
  attrs: { spread },
  content: items.map((content) => item({ spread, checked: false }, content)),
})
const quote = (...content: Json[]): Json => ({ type: 'blockquote', content })
const heading = (level: number, text: string): Json => ({
  type: 'heading',
  attrs: { level },
  content: [{ type: 'text', text }],
})
const code = (text: string): Json => ({
  type: 'code_block',
  content: [{ type: 'text', text }],
})
const hr: Json = { type: 'hr' }
const element = (name: string, ...content: Json[]): Json => ({
  type: 'mdx_jsx_flow',
  attrs: { name, attributes: [] },
  content,
})
const cell = (type: string, text?: string): Json => ({
  type,
  content: [p(text)],
})
// A table with an empty cell.
const table: Json = {
  type: 'table',
  content: [
    {
      type: 'table_header_row',
      content: [cell('table_header', 'a'), cell('table_header', 'b')],
    },
    {
      type: 'table_row',
      content: [cell('table_cell'), cell('table_cell', '2')],
    },
  ],
}

interface Tools {
  doc: (content: Json[]) => ProseNode
  parse: (markdown: string) => ProseNode
  serialize: (doc: ProseNode) => string
}

// Run `fn` with the parser and the serializer of an editor with the
// commonmark and the gfm presets, and with MDX or not.
async function withTools<T>(useMdx: boolean, fn: (tools: Tools) => T) {
  const editor = Editor.make().use(commonmark).use(gfm)
  if (useMdx) editor.use(mdx)
  await editor.create()
  try {
    const { ctx } = editor
    return fn({
      doc: (content) =>
        ctx.get(schemaCtx).nodeFromJSON({ type: 'doc', content }),
      parse: (markdown) => ctx.get(parserCtx)(markdown),
      serialize: (doc) => ctx.get(serializerCtx)(doc),
    })
  } finally {
    await editor.destroy().catch(() => {})
  }
}

// Write a document, read what was written, and write that again.
const tripOf = (useMdx: boolean, content: Json[]) =>
  withTools(useMdx, ({ doc, parse, serialize }) => {
    const markdown = serialize(doc(content))
    const back = parse(markdown)
    return { markdown, back: back.toJSON(), again: serialize(back) }
  })

describe('mdx empty line', () => {
  it.each([
    [
      'between blocks',
      'a\n\n<br />\n\nb\n',
      'paragraph("a"), paragraph, paragraph("b")',
    ],
    [
      'in a list item',
      '* a\n\n  <br />\n\n  b\n',
      'bullet_list(list_item(paragraph("a"), paragraph, paragraph("b")))',
    ],
    ['in a blockquote', '> <br />\n', 'blockquote(paragraph)'],
    [
      'in a component',
      '<Callout>\n  a\n\n  <br />\n\n  b\n</Callout>\n',
      'mdx_jsx_flow(paragraph("a"), paragraph, paragraph("b"))',
    ],
  ])('keeps an empty paragraph %s', async (_name, markdown, expected) => {
    expect(await docOf(markdown)).toBe(`doc(${expected})`)
    expect(await roundTrip(markdown)).toBe(markdown)
  })

  it('reads a placeholder in a table cell as an empty cell', async () => {
    const markdown = '| a | b |\n| - | - |\n| <br /> | 2 |\n'

    expect(await docOf(markdown, { plugins: [gfm] })).toContain(
      'table_row(table_cell(paragraph), table_cell(paragraph("2")))'
    )
  })

  it('keeps a `br` that is not a placeholder', async () => {
    expect(await docOf('a <br /> b\n')).toBe(
      'doc(paragraph("a ", mdx_jsx_text, " b"))'
    )
    expect(await docOf('<br clear="all" />\n')).toBe('doc(mdx_jsx_flow)')
  })

  it('registers the flow element as a block container', async () => {
    await withEditor('', (editor) => {
      expect(editor.ctx.get(blockContainerTypes.key)).toContain(
        'mdxJsxFlowElement'
      )
    })
  })

  it('leaves a `br` an element with no empty line plugin', async () => {
    const markdown = 'a\n\n<br />\n\nb\n'
    const editor = Editor.make().config((ctx) => {
      ctx.set(defaultValueCtx, markdown)
    })
    editor
      .use(
        commonmark.filter(
          (plugin) => !remarkPreserveEmptyLinePlugin.includes(plugin)
        )
      )
      .use(mdx)
    await editor.create()
    try {
      expect(viewOf(editor).state.doc.toString()).toBe(
        'doc(paragraph("a"), mdx_jsx_flow, paragraph("b"))'
      )
      expect(markdownOf(editor)).toBe(markdown)
    } finally {
      await editor.destroy()
    }
  })

  it('leaves a container that it did not add when it is removed', async () => {
    const own = 'mdxJsxFlowElement'
    await withEditor(
      '',
      async (editor) => {
        await editor.remove(mdxBlockContainer)
        expect(editor.ctx.get(blockContainerTypes.key)).toContain(own)
      },
      {
        config: (ctx) =>
          ctx.update(blockContainerTypes.key, (types) => [...types, own]),
      }
    )
  })

  it('takes the container that it added away when it is removed', async () => {
    await withEditor('', async (editor) => {
      await editor.remove(mdxBlockContainer)
      expect(editor.ctx.get(blockContainerTypes.key)).not.toContain(
        'mdxJsxFlowElement'
      )
    })
  })

  // `remarkPreserveEmptyLinePlugin` puts a blank line after a placeholder
  // in a tight item, so the item reads back as a loose one. The editor
  // without MDX does the same, and the document is the same.
  it.each<[string, Json[]]>([
    ['between paragraphs', [p('a'), p(), p('b')]],
    ['at the start', [p(), p('a')]],
    ['at the end', [p('a'), p()]],
    ['three times in a row', [p('a'), p(), p(), p(), p('b')]],
    ['first in a tight item', [bullets(false, [p(), p('b')])]],
    ['alone in a tight item', [bullets(false, [p('a')], [p()], [p('b')])]],
    ['in the middle of a tight item', [bullets(false, [p('a'), p(), p('b')])]],
    ['last in a tight item', [bullets(false, [p('a'), p()], [p('c')])]],
    ['twice in a tight item', [bullets(false, [p('a'), p(), p(), p('b')])]],
    ['first in a loose item', [bullets(true, [p(), p('b')])]],
    ['in the middle of a loose item', [bullets(true, [p('a'), p(), p('b')])]],
    ['last in a loose item', [bullets(true, [p('a'), p()], [p('c')])]],
    [
      'before a list in a tight item',
      [bullets(false, [p('a'), p(), bullets(false, [p('c')])])],
    ],
    [
      'first in a nested tight item',
      [bullets(false, [p('a'), bullets(false, [p(), p('b')])])],
    ],
    [
      'in the middle of a nested tight item',
      [bullets(false, [p('a'), bullets(false, [p('x'), p(), p('b')])])],
    ],
    [
      'last in a nested tight item',
      [bullets(false, [p('a'), bullets(false, [p('x'), p()])], [p('c')])],
    ],
    ['in a tight ordered item', [ordered(false, [p('a'), p(), p('b')])]],
    [
      'alone in a tight ordered item',
      [ordered(false, [p('a')], [p()], [p('b')])],
    ],
    ['in a loose ordered item', [ordered(true, [p('a'), p(), p('b')])]],
    ['first in a tight task item', [tasks(false, [p(), p('b')])]],
    ['alone in a tight task item', [tasks(false, [p('a')], [p()], [p('b')])]],
    [
      'in the middle of a tight task item',
      [tasks(false, [p('a'), p(), p('b')])],
    ],
    [
      'first in a tight task item before a list',
      [tasks(false, [p(), bullets(false, [p('c')])])],
    ],
    [
      'first in a tight task item before code',
      [tasks(false, [p(), code('x')])],
    ],
    [
      'first in a tight task item before a blockquote',
      [tasks(false, [p(), quote(p('q'))])],
    ],
    ['first in a tight task item before a rule', [tasks(false, [p(), hr])]],
    ['alone in a blockquote', [quote(p())]],
    ['in a blockquote', [quote(p('a'), p(), p('b'))]],
    [
      'in a blockquote in a tight item',
      [bullets(false, [p('a'), quote(p('q'), p(), p('r'))])],
    ],
    [
      'before a blockquote in a tight item',
      [bullets(false, [p('a'), p(), quote(p('q'))])],
    ],
    ['between headings', [heading(1, 'a'), p(), heading(2, 'b')]],
    ['around a code block', [p(), code('x'), p()]],
    ['around a rule', [p(), hr, p()]],
    ['around a table', [p(), table, p()]],
    ['in a table cell', [table]],
    ['before code in a tight item', [bullets(false, [p('a'), p(), code('x')])]],
    [
      'before a heading in a tight item',
      [bullets(false, [p('a'), p(), heading(2, 'h')])],
    ],
    ['before a rule in a tight item', [bullets(false, [p('a'), p(), hr])]],
    ['first before code in a tight item', [bullets(false, [p(), code('x')])]],
  ])(
    'gives the document of the editor without MDX for an empty paragraph %s',
    async (_name, content) => {
      const plain = await tripOf(false, content)
      const withMdx = await tripOf(true, content)

      expect(withMdx.markdown).toBe(plain.markdown)
      expect(withMdx.back).toEqual(plain.back)
      expect(withMdx.again).toBe(withMdx.markdown)
    }
  )

  it.each<[string, Json[], string]>([
    [
      'in a component',
      [element('Callout', p('a'), p(), p('b'))],
      '<Callout>\n  a\n\n  <br />\n\n  b\n</Callout>\n',
    ],
    [
      'alone in a component',
      [element('Callout', p())],
      '<Callout>\n  <br />\n</Callout>\n',
    ],
    [
      'first and last in a component',
      [element('Callout', p(), p('a'), p())],
      '<Callout>\n  <br />\n\n  a\n\n  <br />\n</Callout>\n',
    ],
    [
      'in a nested component',
      [element('A', element('B', p()))],
      '<A>\n  <B>\n    <br />\n  </B>\n</A>\n',
    ],
    [
      'before a list in a component',
      [element('C', p(), bullets(false, [p('a')]))],
      '<C>\n  <br />\n\n  * a\n</C>\n',
    ],
    [
      'in a tight item in a component',
      [element('Callout', bullets(false, [p('a'), p(), p('b')]))],
      '<Callout>\n  * a\n\n    <br />\n\n    b\n</Callout>\n',
    ],
    [
      'alone in a tight item in a component',
      [element('Callout', bullets(false, [p('a')], [p()]))],
      '<Callout>\n  * a\n  * <br />\n</Callout>\n',
    ],
    [
      'between components',
      [element('X'), p(), element('Y')],
      '<X />\n\n<br />\n\n<Y />\n',
    ],
    [
      'before a component in a tight item',
      [bullets(false, [p('a'), p(), element('X')])],
      '* a\n\n  <br />\n\n  <X />\n',
    ],
    [
      'after a component in a tight item',
      [bullets(false, [p('a'), element('X'), p()], [p('c')])],
      '* a\n  <X />\n  <br />\n* c\n',
    ],
    [
      'first in a tight task item before a component',
      [tasks(false, [p(), element('X')])],
      '* [ ] <br />\n  <X />\n',
    ],
  ])('keeps an empty paragraph %s', async (_name, content, markdown) => {
    const trip = await tripOf(true, content)
    const expected = await withTools(true, ({ doc, parse }) => ({
      doc: doc(content).toString(),
      back: parse(markdown).toString(),
    }))

    expect(trip.markdown).toBe(markdown)
    expect(expected.back).toBe(expected.doc)
    expect(trip.again).toBe(markdown)
  })

  // In MDX a `<br />` that is alone on its line is an element between
  // blocks, also right after a line of text. It reads as an empty
  // paragraph and is written back with blank lines around it. Without
  // MDX it is HTML in the paragraph.
  it.each([
    [
      'after a line of text',
      'a\n<br />\nb\n',
      'doc(paragraph("a"), paragraph, paragraph("b"))',
      'a\n\n<br />\n\nb\n',
    ],
    [
      'in a tight item',
      '- a\n  <br />\n  b\n',
      'doc(bullet_list(list_item(paragraph("a"), paragraph, paragraph("b"))))',
      '- a\n\n  <br />\n\n  b\n',
    ],
    [
      'at the end of a tight item',
      '- a\n  <br />\n- b\n',
      'doc(bullet_list(list_item(paragraph("a"), paragraph), list_item(paragraph("b"))))',
      '- a\n\n  <br />\n- b\n',
    ],
    [
      'alone in a tight item',
      '- <br />\n- b\n',
      'doc(bullet_list(list_item(paragraph), list_item(paragraph("b"))))',
      '- <br />\n- b\n',
    ],
    [
      'before a line of text in a tight item',
      '- <br />\n  b\n',
      'doc(bullet_list(list_item(paragraph, paragraph("b"))))',
      '- <br />\n\n  b\n',
    ],
    [
      'before a list in a tight item',
      '- a\n\n  <br />\n  - c\n',
      'doc(bullet_list(list_item(paragraph("a"), paragraph, bullet_list(list_item(paragraph("c"))))))',
      '- a\n\n  <br />\n\n  - c\n',
    ],
    [
      'before code in a tight item',
      '- <br />\n  ```\n  x\n  ```\n',
      'doc(bullet_list(list_item(paragraph, code_block("x"))))',
      '- ```\n  x\n  ```\n',
    ],
    [
      'in a tight item in a component',
      '<Callout>\n  - a\n    <br />\n    b\n</Callout>\n',
      'doc(mdx_jsx_flow(bullet_list(list_item(paragraph("a"), paragraph, paragraph("b")))))',
      '<Callout>\n  - a\n\n    <br />\n\n    b\n</Callout>\n',
    ],
  ])(
    'reads a `<br />` on its own line %s as an empty paragraph',
    async (_name, markdown, doc, written) => {
      expect(await docOf(markdown)).toBe(doc)
      expect(await roundTrip(markdown)).toBe(written)
      expect(await roundTrip(written)).toBe(written)
    }
  )

  it.each([
    [
      'in the text of a tight item',
      '- a <br /> b\n- c\n',
      'paragraph("a ", mdx_jsx_text, " b")',
    ],
    [
      'at the end of the text of a tight item',
      '- a<br />\n- c\n',
      'paragraph("a", mdx_jsx_text)',
    ],
    [
      'at the start of the text of a tight item',
      '- <br />a\n- c\n',
      'paragraph(mdx_jsx_text, "a")',
    ],
    [
      'before a line of text in a tight task item',
      '- [ ] <br />\n  b\n',
      'paragraph(mdx_jsx_text, hardbreak, "b")',
    ],
  ])('keeps a `<br />` %s inline', async (_name, markdown, paragraph) => {
    expect(await docOf(markdown, { plugins: [gfm] })).toContain(paragraph)
    expect(await roundTrip(markdown, { plugins: [gfm] })).toBe(markdown)
  })
})
