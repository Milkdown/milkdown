import type { Ctx } from '@milkdown/ctx'

import { preserveSourceCtx } from '@milkdown/core'
import { describe, expect, it } from 'vitest'

import type { FrontmatterOptions } from '..'

import { remarkFrontmatterPlugin } from '..'
import { docOf, load, markdownOf, viewOf, withEditor } from './test-utils'

const withOptions = (options: FrontmatterOptions) => ({
  config: (ctx: Ctx) => ctx.set(remarkFrontmatterPlugin.options.key, options),
})

// The rules of `remark-frontmatter`, in the order of the table in the
// design.
describe('frontmatter round trip', () => {
  it.each([
    [
      'a closed fence',
      '---\ntitle: a\n---\n\n# hi\n',
      'doc(frontmatter("title: a"), heading("hi"))',
      '---\ntitle: a\n---\n\n# hi\n',
    ],
    [
      'spaces after the fences',
      '---  \ntitle: a\n---   \n\n# hi\n',
      'doc(frontmatter("title: a"), heading("hi"))',
      '---\ntitle: a\n---\n\n# hi\n',
    ],
    [
      'an empty frontmatter',
      '---\n---\n',
      'doc(frontmatter, paragraph)',
      '---\n---\n',
    ],
    [
      'an empty frontmatter before text',
      '---\n---\n\nbody\n',
      'doc(frontmatter, paragraph("body"))',
      '---\n---\n\nbody\n',
    ],
    [
      'a fence that is not closed',
      '---\ntitle: a\n',
      'doc(hr, paragraph("title: a"))',
      '***\n\ntitle: a\n',
    ],
    [
      'a blank line first',
      '\n---\ntitle: a\n---\n',
      'doc(hr, heading("title: a"))',
      '***\n\n## title: a\n',
    ],
    [
      'a space before the fence',
      ' ---\ntitle: a\n---\n',
      'doc(hr, heading("title: a"))',
      '***\n\n## title: a\n',
    ],
    [
      'fences after the start of the document',
      'text\n\n---\ntitle: a\n---\n',
      'doc(paragraph("text"), hr, heading("title: a"))',
      'text\n\n***\n\n## title: a\n',
    ],
    [
      'toml fences with the default options',
      '+++\ntitle = "a"\n+++\n\nbody\n',
      'doc(paragraph("+++", hardbreak, "title = \\"a\\"", hardbreak, "+++"), paragraph("body"))',
      '+++\ntitle = "a"\n+++\n\nbody\n',
    ],
    [
      'a document of only a frontmatter',
      '---\na: 1\n---',
      'doc(frontmatter("a: 1"), paragraph)',
      '---\na: 1\n---\n',
    ],
  ])('reads %s', async (_name, markdown, doc, output) => {
    expect(await load(markdown)).toEqual({ doc, markdown: output })
  })

  it('keeps comments, spaces, blank lines and flow sequences', async () => {
    const value = [
      '# a comment',
      'title:    a   ',
      '',
      'tags: [',
      '  a,   # in the list',
      '  b',
      ']',
      '',
      '',
      'nested:',
      '    key: "value"',
    ].join('\n')
    const markdown = `---\n${value}\n---\n\nbody\n`

    const result = await withEditor(markdown, (editor) => {
      const { doc } = viewOf(editor).state
      return { value: doc.firstChild?.textContent, doc }
    })
    expect(result.value).toBe(value)
    expect(await load(markdown)).toEqual({
      doc: `doc(frontmatter(${JSON.stringify(value)}), paragraph("body"))`,
      markdown,
    })
  })

  it('keeps a value that looks like markdown as text', async () => {
    const markdown = '---\ntitle: "*a* <b>"\nlink: [x](y)\n---\n\nbody\n'
    expect(await load(markdown)).toEqual({
      doc: 'doc(frontmatter("title: \\"*a* <b>\\"\\nlink: [x](y)"), paragraph("body"))',
      markdown,
    })
  })

  it('reads toml fences when the options have toml', async () => {
    const markdown = '+++\ntitle = "a"\n+++\n\nbody\n'
    const options = withOptions(['yaml', 'toml'])

    expect(await load(markdown, options)).toEqual({
      doc: 'doc(frontmatter("title = \\"a\\""), paragraph("body"))',
      markdown,
    })
    const attrs = await withEditor(
      markdown,
      (editor) => viewOf(editor).state.doc.firstChild?.attrs,
      options
    )
    expect(attrs).toEqual({ format: 'toml' })
  })

  it('reads yaml fences when the options have toml', async () => {
    const markdown = '---\na: 1\n---\n\nbody\n'
    expect(await load(markdown, withOptions(['yaml', 'toml']))).toEqual({
      doc: 'doc(frontmatter("a: 1"), paragraph("body"))',
      markdown,
    })
  })

  it('does not read yaml fences when the options have only toml', async () => {
    expect(await load('---\na: 1\n---\n', withOptions('toml'))).toEqual({
      doc: 'doc(hr, heading("a: 1"))',
      markdown: '***\n\n## a: 1\n',
    })
  })

  it('reads a custom matter with its type as the format', async () => {
    const markdown = '~~~json~~~\n{"a": 1}\n~~~json~~~\n\nbody\n'
    const options = withOptions(['yaml', { type: 'json', fence: '~~~json~~~' }])

    expect(await load(markdown, options)).toEqual({
      doc: 'doc(frontmatter("{\\"a\\": 1}"), paragraph("body"))',
      markdown,
    })
    const attrs = await withEditor(
      markdown,
      (editor) => viewOf(editor).state.doc.firstChild?.attrs,
      options
    )
    expect(attrs).toEqual({ format: 'json' })
  })

  // Put a frontmatter in front of `body` and write the document.
  const insert = (attrs: { format: string } | null, text: string) =>
    withEditor(
      'body\n',
      (editor) => {
        const view = viewOf(editor)
        const { schema } = view.state
        const node = schema.nodes.frontmatter!.create(
          attrs,
          text ? schema.text(text) : null
        )
        view.dispatch(view.state.tr.insert(0, node))
        return markdownOf(editor)
      },
      withOptions(['yaml', 'toml'])
    )

  it('writes the format of the node as the fences', async () => {
    expect(await insert({ format: 'toml' }, 'a = 1')).toBe(
      '+++\na = 1\n+++\n\nbody\n'
    )
  })

  it('writes an empty frontmatter that the editor made', async () => {
    expect(await insert(null, '')).toBe('---\n---\n\nbody\n')
  })

  // The serializer must never write a node of a type that it has no
  // handler for.
  it.each([
    ['toml', '```toml\na = 1\n```\n\nbody\n'],
    ['paragraph', '```paragraph\na = 1\n```\n\nbody\n'],
    ['code', '```code\na = 1\n```\n\nbody\n'],
  ])(
    'writes a format `%s` that the editor does not read as a code block',
    async (format, output) => {
      const markdown = await withEditor('body\n', (editor) => {
        const view = viewOf(editor)
        const { schema } = view.state
        const node = schema.nodes.frontmatter!.create(
          { format },
          schema.text('a = 1')
        )
        view.dispatch(view.state.tr.insert(0, node))
        return markdownOf(editor)
      })
      expect(markdown).toBe(output)
    }
  )

  // A limit of the syntax: the first line `---` closes the frontmatter.
  // The serializer cannot escape a line `---` in the value.
  it('cannot keep a line `---` in the value, as a limit of the syntax', async () => {
    const result = await withEditor('body\n', (editor) => {
      const view = viewOf(editor)
      const { schema } = view.state
      const node = schema.nodes.frontmatter!.create(
        null,
        schema.text('a: 1\n---\nb: 2')
      )
      view.dispatch(view.state.tr.insert(0, node))
      return markdownOf(editor)
    })
    expect(result).toBe('---\na: 1\n---\nb: 2\n---\n\nbody\n')
    expect(await load(result)).toEqual({
      doc: 'doc(frontmatter("a: 1"), heading("b: 2"), paragraph("body"))',
      markdown: '---\na: 1\n---\n\n## b: 2\n\nbody\n',
    })
  })

  describe('a custom matter with `anywhere: true`', () => {
    // `%%%` is not a fence of code in markdown.
    const anywhere = {
      config: (ctx: Ctx) =>
        ctx.set(remarkFrontmatterPlugin.options.key, [
          'yaml',
          { type: 'custom', fence: '%%%', anywhere: true },
        ]),
    }
    const markdown = '%%%\nx: 1\n%%%\n\npara\n\n%%%\ny: 2\n%%%\n'

    it('reads the matter at the start as the frontmatter', async () => {
      const result = await withEditor(
        markdown,
        (editor) => {
          const { doc } = viewOf(editor).state
          return {
            doc: docOf(editor),
            first: doc.child(0).attrs,
            last: doc.child(2).attrs,
            markdown: markdownOf(editor),
          }
        },
        anywhere
      )
      expect(result).toEqual({
        doc: 'doc(frontmatter("x: 1"), paragraph("para"), code_block("y: 2"))',
        first: { format: 'custom' },
        last: { language: 'custom', meta: null },
        markdown: '%%%\nx: 1\n%%%\n\npara\n\n```custom\ny: 2\n```\n',
      })
    })

    it('keeps the text of the matters with source preservation', async () => {
      const result = await withEditor(markdown, markdownOf, {
        config: (ctx) => {
          anywhere.config(ctx)
          ctx.set(preserveSourceCtx, true)
        },
      })
      expect(result).toBe(markdown)
    })

    it('reads a matter after a blank line at the start as a code block', async () => {
      expect(await load('\n%%%\nx: 1\n%%%\n\npara\n', anywhere)).toEqual({
        doc: 'doc(code_block("x: 1"), paragraph("para"))',
        markdown: '```custom\nx: 1\n```\n\npara\n',
      })
    })

    it('reads a matter in a container as text', async () => {
      // The syntax finds a matter only between the blocks of the root.
      expect(await load('para\n\n> %%%\n> z: 3\n> %%%\n', anywhere)).toEqual({
        doc: 'doc(paragraph("para"), blockquote(paragraph("%%%", hardbreak, "z: 3", hardbreak, "%%%")))',
        markdown: 'para\n\n> \\%%%\n> z: 3\n> \\%%%\n',
      })
    })
  })

  // The parser drops a byte order mark. The fences after it are at the
  // first byte of the text.
  it('reads a frontmatter after a byte order mark', async () => {
    expect(await load('\uFEFF---\na: 1\n---\n\nbody\n')).toEqual({
      doc: 'doc(frontmatter("a: 1"), paragraph("body"))',
      markdown: '---\na: 1\n---\n\nbody\n',
    })
  })
})
