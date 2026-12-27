import {
  Editor,
  defaultValueCtx,
  editorViewCtx,
  parserCtx,
  rootCtx,
  schemaCtx,
  serializerCtx,
} from '@milkdown/kit/core'
import { commonmark } from '@milkdown/kit/preset/commonmark'
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest'

import { Crepe } from '../../core'
import { mathInlineSchema } from './inline-latex'
import { mathInlineRegex } from './input-rule'
import {
  inlineMathStringifyConfig,
  remarkInlineMathGuardPlugin,
  remarkMathPlugin,
} from './remark'

async function createEditor(markdown: string) {
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, document.createElement('div'))
      ctx.set(defaultValueCtx, markdown)
    })
    .config(inlineMathStringifyConfig)
    .use(commonmark)
    .use(remarkMathPlugin)
    .use(remarkInlineMathGuardPlugin)
    .use(mathInlineSchema)
  await editor.create()
  return editor
}

async function parse(markdown: string) {
  const editor = await createEditor(markdown)
  return editor.ctx.get(editorViewCtx).state.doc
}

function hasMath(doc: Awaited<ReturnType<typeof parse>>) {
  let found = false
  doc.descendants((node) => {
    if (node.type.name === 'math_inline') found = true
  })
  return found
}

describe('inline math parsing', () => {
  test.each([
    'Lunch was $5 and dinner $10.',
    'costs $ 5 and $ 10',
    'a $x $ b',
    'it is $5 and $10 and more',
    'It costs $5-$10 today',
    '$x$2',
  ])('keeps "%s" as plain text', async (md) => {
    expect(hasMath(await parse(md))).toBe(false)
  })

  test.each(['$E=mc^2$', 'a $x$ b', 'cost $5$ today', '$x$&#x32;'])(
    'parses "%s" as math',
    async (md) => {
      expect(hasMath(await parse(md))).toBe(true)
    }
  )

  // The guard turned everything between two prices into plain text, and the
  // next save escaped the markdown in it.
  test.each([
    ['**$5** and **$10**', '**\\$5** and **\\$10**'],
    ['$5 [here](/a) or $10', '\\$5 [here](/a) or \\$10'],
    ['$5 \\* or $10', '\\$5 \\* or \\$10'],
    ['$5 &lt; $10', '\\$5 < \\$10'],
    ['> $5 *a*\n> b $10', '> \\$5 *a*\n> b \\$10'],
  ])('reads the markdown between the prices of "%s"', async (md, saved) => {
    const editor = await createEditor(md)
    const doc = editor.ctx.get(editorViewCtx).state.doc
    expect(hasMath(doc)).toBe(false)
    expect(editor.ctx.get(serializerCtx)(doc)).toBe(`${saved}\n`)
  })

  test('reads math after a price', async () => {
    const doc = await parse('$5 and $x$')
    const paragraph = doc.firstChild!
    expect(paragraph.childCount).toBe(2)
    expect(paragraph.child(0).text).toBe('$5 and ')
    expect(paragraph.child(1).attrs.value).toBe('x')
  })
})

describe('inline math serializing', () => {
  // The guard reads `$x$2` as text. Math followed by a digit must be saved
  // in a form that loads back as math (#2516).
  test.each([
    ['x', '2', '$x$&#x32;'],
    ['x', '0.5', '$x$&#x30;.5'],
    ['\\sim', '3 to 5 days', '$\\sim$&#x33; to 5 days'],
    ['x +\ny', '2', '$x +\ny$&#x32;'],
    ['x', ' 2', '$x$ 2'],
    ['x', 'a2', '$x$a2'],
  ])(
    'saves math "%s" followed by "%s" as "%s"',
    async (value, text, markdown) => {
      const editor = await createEditor('')
      const schema = editor.ctx.get(schemaCtx)
      const doc = schema.node('doc', null, [
        schema.node('paragraph', null, [
          mathInlineSchema.type(editor.ctx).create({ value }),
          schema.text(text),
        ]),
      ])

      const saved = editor.ctx.get(serializerCtx)(doc)
      expect(saved).toBe(`${markdown}\n`)
      expect(editor.ctx.get(parserCtx)(saved).eq(doc)).toBe(true)
    }
  )

  test('encodes the digit of a text that ends with a space', async () => {
    const editor = await createEditor('')
    const schema = editor.ctx.get(schemaCtx)
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [
        mathInlineSchema.type(editor.ctx).create({ value: 'x' }),
        schema.text('2 apples '),
        schema.text('bold', [schema.mark('strong')]),
      ]),
    ])

    const saved = editor.ctx.get(serializerCtx)(doc)
    expect(saved).toBe('$x$&#x32; apples **bold**\n')
    expect(editor.ctx.get(parserCtx)(saved).eq(doc)).toBe(true)
  })

  test('leaves a digit that does not follow math as it is', async () => {
    const editor = await createEditor('1 $x$ 2 and $5')
    const doc = editor.ctx.get(editorViewCtx).state.doc

    expect(editor.ctx.get(serializerCtx)(doc)).toBe('1 $x$ 2 and \\$5\n')
  })

  // The guard reads `$x $` and `$ x$` as text. Spaces at the ends of math
  // must not be saved (#2534).
  test.each([
    ['x ', '$x$'],
    [' x', '$x$'],
    [' x ', '$x$'],
    ['\tx\t', '$x$'],
    [' a + b ', '$a + b$'],
    // `\\` is a line break, so the space after it is not a control space.
    ['x\\\\ ', '$x\\\\$'],
  ])('saves math "%s" as "%s"', async (value, markdown) => {
    const editor = await createEditor('')
    const schema = editor.ctx.get(schemaCtx)
    const math = mathInlineSchema.type(editor.ctx)
    const paragraph = (value: string) =>
      schema.node('paragraph', null, [
        schema.text('a '),
        math.create({ value }),
        schema.text(' b'),
      ])

    const saved = editor.ctx.get(serializerCtx)(
      schema.node('doc', null, [paragraph(value)])
    )
    expect(saved).toBe(`a ${markdown} b\n`)
    expect(
      editor.ctx
        .get(parserCtx)(saved)
        .eq(schema.node('doc', null, [paragraph(value.trim())]))
    ).toBe(true)
  })

  // A code span holds text only, so it cannot hold math.
  test('saves math that has an inline code mark', async () => {
    const editor = await createEditor('')
    const schema = editor.ctx.get(schemaCtx)
    const marks = [schema.mark('inlineCode')]
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [
        schema.text('a ', marks),
        mathInlineSchema.type(editor.ctx).create({ value: 'x' }, null, marks),
        schema.text(' b', marks),
      ]),
    ])

    const saved = editor.ctx.get(serializerCtx)(doc)
    expect(saved).toBe('`a `$x$` b`\n')
    expect(editor.ctx.get(parserCtx)(saved).toString()).toBe(
      'doc(paragraph(inlineCode("a "), math_inline, inlineCode(" b")))'
    )
  })

  // `$$` at the start of a line opens a math block that takes the rest of
  // the document, and `$  $` reads back as text.
  test.each(['', '  '])('does not save empty math "%s"', async (value) => {
    const editor = await createEditor('')
    const schema = editor.ctx.get(schemaCtx)
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [
        mathInlineSchema.type(editor.ctx).create({ value }),
      ]),
      schema.node('paragraph', null, [schema.text('hello')]),
    ])

    const saved = editor.ctx.get(serializerCtx)(doc)
    expect(saved).not.toContain('$')
    expect(
      editor.ctx
        .get(parserCtx)(saved)
        .eq(
          schema.node('doc', null, [
            schema.node('paragraph', null, [schema.text('hello')]),
          ])
        )
    ).toBe(true)
  })

  // An empty mark around the math would be saved as `****`, which reads
  // back as a thematic break.
  test('does not save the marks of empty math', async () => {
    const editor = await createEditor('')
    const schema = editor.ctx.get(schemaCtx)
    const strong = [schema.mark('strong')]
    const math = mathInlineSchema.type(editor.ctx)
    const serialize = editor.ctx.get(serializerCtx)

    const alone = schema.node('doc', null, [
      schema.node('paragraph', null, [
        math.create({ value: '' }, null, strong),
      ]),
      schema.node('paragraph', null, [schema.text('hello')]),
    ])
    expect(
      editor.ctx
        .get(parserCtx)(serialize(alone))
        .eq(
          schema.node('doc', null, [
            schema.node('paragraph', null, [schema.text('hello')]),
          ])
        )
    ).toBe(true)

    const inText = schema.node('doc', null, [
      schema.node('paragraph', null, [
        schema.text('a '),
        math.create({ value: ' ' }, null, strong),
        schema.text(' b'),
      ]),
    ])
    expect(serialize(inText)).toBe('a  b\n')
  })

  // A value that is not a string must not break the whole document.
  test.each([
    [null, ''],
    [5, '$5$'],
  ])('saves the math value %s as "%s"', async (value, markdown) => {
    const editor = await createEditor('')
    const schema = editor.ctx.get(schemaCtx)
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [
        mathInlineSchema.type(editor.ctx).create({ value }),
      ]),
    ])

    expect(editor.ctx.get(serializerCtx)(doc).trim()).toBe(markdown)
  })

  // Dropping the space of `\ ` would leave `x\`, which is not valid TeX.
  test('keeps a trailing control space', async () => {
    const editor = await createEditor('')
    const schema = editor.ctx.get(schemaCtx)
    const doc = schema.node('doc', null, [
      schema.node('paragraph', null, [
        mathInlineSchema.type(editor.ctx).create({ value: 'x\\  ' }),
      ]),
    ])

    expect(editor.ctx.get(serializerCtx)(doc)).toBe('$x\\ $\n')
  })
})

describe('inline math in crepe', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  test('keeps math followed by a typed digit after a reload', async () => {
    const crepe = new Crepe({ defaultValue: '$x$' })
    await crepe.create()
    const view = crepe.editor.ctx.get(editorViewCtx)
    // The paragraph opens at 0 and the math node takes 1 to 2.
    view.dispatch(view.state.tr.insertText('2', 2))

    const markdown = crepe.getMarkdown()
    expect(markdown).toBe('$x$&#x32;\n')
    await crepe.destroy()

    const reopened = new Crepe({ defaultValue: markdown })
    await reopened.create()
    const doc = reopened.editor.ctx.get(editorViewCtx).state.doc
    expect(hasMath(doc)).toBe(true)
    expect(doc.textContent).toBe('2')
    expect(reopened.getMarkdown()).toBe(markdown)
    await reopened.destroy()
  })

  test.each([
    ['the default', undefined, 'Confirm'],
    ['the one of the config', 'Apply', 'Apply'],
  ])('names the confirm button with %s', async (_, label, name) => {
    const crepe = new Crepe({
      defaultValue: '$x$',
      featureConfigs: {
        [Crepe.Feature.Latex]: { inlineEditConfirmLabel: label },
      },
    })
    await crepe.create()
    const button = document.body.querySelector(
      '.milkdown-latex-inline-edit button'
    )
    expect(button?.getAttribute('aria-label')).toBe(name)
    expect(button?.getAttribute('title')).toBe(name)
    await crepe.destroy()
  })

  // Typing `$` after `$` and inline math must not replace the math (#2603).
  test('keeps math when a dollar sign is typed after it', async () => {
    const crepe = new Crepe({ defaultValue: '' })
    await crepe.create()
    const view = crepe.editor.ctx.get(editorViewCtx)

    for (const char of '$$1=1$$') {
      const { from, to } = view.state.selection
      const handled = view.someProp('handleTextInput', (f) =>
        f(view, from, to, char, () => view.state.tr.insertText(char, from, to))
      )
      if (!handled) view.dispatch(view.state.tr.insertText(char, from, to))
    }

    const paragraph = view.state.doc.firstChild!
    expect(paragraph.childCount).toBe(3)
    expect(paragraph.child(0).text).toBe('$')
    expect(paragraph.child(1).type.name).toBe('math_inline')
    expect(paragraph.child(1).attrs.value).toBe('1=1')
    expect(paragraph.child(2).text).toBe('$')
    await crepe.destroy()
  })
})

describe('inline math in a table', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  function mathValues(crepe: Crepe) {
    const values: string[] = []
    crepe.editor.ctx.get(editorViewCtx).state.doc.descendants((node) => {
      if (node.type.name === 'math_inline') values.push(node.attrs.value)
    })
    return values
  }

  // A pipe with no backslash ends the cell, so the math was cut in two and
  // the table got more columns.
  test.each([
    ['|x|', '\\|x\\|', '|x|'],
    ['a \\\\| b', 'a \\\\\\| b', 'a \\\\| b'],
    ['\\|x\\|_2', '\\Vert x\\Vert_2', '\\Vert x\\Vert_2'],
    ['x \\ y', 'x \\ y', 'x \\ y'],
  ])('saves math "%s" as "%s"', async (value, saved, reopened) => {
    const crepe = new Crepe({
      defaultValue: '| $x$ | b |\n| --- | - |\n| c | d |\n',
    })
    await crepe.create()
    const view = crepe.editor.ctx.get(editorViewCtx)
    // The table, the row, the cell and the paragraph open before the math.
    view.dispatch(view.state.tr.setNodeAttribute(4, 'value', value))

    const markdown = crepe.getMarkdown()
    expect(markdown).toContain(`| $${saved}$ | b |\n`)

    crepe.setMarkdown(markdown)
    expect(mathValues(crepe)).toEqual([reopened])
    expect(crepe.getMarkdown()).toBe(markdown)
    await crepe.destroy()
  })

  test('reads an escaped pipe only in a table as a pipe', async () => {
    const markdown = '| $P(A\\|B)$ |\n| --------- |\n\n$\\|x\\|$ $|x|$\n'
    const crepe = new Crepe({ defaultValue: markdown })
    await crepe.create()
    expect(mathValues(crepe)).toEqual(['P(A|B)', '\\|x\\|', '|x|'])
    expect(crepe.getMarkdown()).toBe(markdown)
    await crepe.destroy()
  })
})

describe('inline math input rule', () => {
  test.each(['$E=mc^2$', '$x$', 'a $a b$'])('matches "%s"', (text) => {
    expect(mathInlineRegex.test(text)).toBe(true)
  })

  test.each([
    'Lunch was $5 and dinner $',
    '$ x$',
    '$x $',
    '$$',
    '$',
    '$\uFFFC$',
    'a $x\uFFFCy$',
    '$\uFFFCx$',
    '$x\uFFFC$',
  ])('does not match "%s"', (text) => {
    expect(mathInlineRegex.test(text)).toBe(false)
  })
})

describe('a latex fence in crepe', () => {
  // jsdom has no IntersectionObserver. A code block waits for one before
  // it mounts its editor, so a stub that never fires keeps it unmounted.
  beforeEach(() => {
    vi.stubGlobal(
      'IntersectionObserver',
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      }
    )
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    document.body.replaceChildren()
  })

  test('is written as display math without a meta', async () => {
    const crepe = new Crepe({ defaultValue: '```latex\nx^2\n```\n' })
    await crepe.create()
    expect(crepe.getMarkdown()).toBe('$$\nx^2\n$$\n')
    await crepe.destroy()
  })

  test('stays a fence with a meta', async () => {
    const markdown = '```latex title="area"\nx^2\n```\n'
    const crepe = new Crepe({ defaultValue: markdown })
    await crepe.create()
    expect(crepe.getMarkdown()).toBe(markdown)
    await crepe.destroy()
  })
})
