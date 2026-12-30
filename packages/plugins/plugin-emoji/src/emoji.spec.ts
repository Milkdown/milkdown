import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  serializerCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { TextSelection } from '@milkdown/prose/state'
import { expect, onTestFinished, test } from 'vitest'

import { emoji } from '.'

async function createEditor(markdown: string) {
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, markdown)
    })
    .use(commonmark)
    .use(emoji)
  await editor.create()
  onTestFinished(async () => {
    await editor.destroy()
  })
  const view = editor.ctx.get(editorViewCtx)
  const toMarkdown = () => editor.ctx.get(serializerCtx)(view.state.doc)
  return { view, toMarkdown }
}

/// Type `text` at `pos`, one character at a time, as a user does.
function type(
  view: Awaited<ReturnType<typeof createEditor>>['view'],
  pos: number,
  text: string
) {
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
  )
  for (const char of text) {
    const { from, to } = view.state.selection
    const insert = () => view.state.tr.insertText(char, from, to)
    const handled = view.someProp('handleTextInput', (f) =>
      f(view, from, to, char, insert)
    )
    if (!handled) view.dispatch(insert())
  }
}

test.each([
  ['a :smile: b', 'a 😄 b'],
  [':+1: :-1:', '👍 👎'],
  ['**b :smile: c**', '**b 😄 c**'],
  [':thumbsup: :partying_face:', '👍 🥳'],
])('parses the shortcodes of %j as text', async (markdown, expected) => {
  const { view, toMarkdown } = await createEditor(markdown)
  expect(view.state.doc.textContent).toBe(expected.replaceAll('*', ''))
  expect(view.state.doc.firstChild?.childCount).toBe(1)
  expect(toMarkdown()).toBe(`${expected}\n`)
})

test.each([
  'a 😄 b',
  'a ™ © b',
  '`x 😄 :smile: y`',
  '<b title="😄">x</b>',
  '```\n:smile: 😄\n```',
  'a :not-an-emoji: b',
  'a :constructor: b',
])('keeps %j', async (markdown) => {
  const { toMarkdown } = await createEditor(markdown)
  expect(toMarkdown()).toBe(`${markdown}\n`)
})

test.each([
  [':smile:', '😄'],
  [':+1:', '👍'],
  [':-1:', '👎'],
  [':partying_face:', '🥳'],
])('replaces a typed %s', async (text, expected) => {
  const { view, toMarkdown } = await createEditor('ab')
  type(view, 2, text)
  expect(toMarkdown()).toBe(`a${expected}b\n`)
})

test('keeps the marks around a typed shortcode', async () => {
  const { view, toMarkdown } = await createEditor('**ab**')
  type(view, 2, ':smile:')
  expect(toMarkdown()).toBe('**a😄b**\n')
})

test.each([':not-an-emoji:', ':constructor:'])(
  'keeps a typed %s',
  async (text) => {
    const { view } = await createEditor('ab')
    type(view, 2, text)
    expect(view.state.doc.textContent).toBe(`a${text}b`)
  }
)

test('does not replace a shortcode typed in inline code', async () => {
  const { view, toMarkdown } = await createEditor('`ab`')
  type(view, 2, ':smile:')
  expect(toMarkdown()).toBe('`a:smile:b`\n')
})
