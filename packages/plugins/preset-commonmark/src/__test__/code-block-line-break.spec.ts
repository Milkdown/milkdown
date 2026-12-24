import type { Editor } from '@milkdown/core'

import { editorViewCtx, parserCtx } from '@milkdown/core'
import { AllSelection, TextSelection } from '@milkdown/prose/state'
import { callCommand, getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import {
  createCodeBlockCommand,
  setBlockTypeCommand,
  turnIntoTextCommand,
  wrapInHeadingCommand,
} from '..'
import { withEditor } from './test-utils'

function select(editor: Editor, from: number, to = from) {
  const view = editor.ctx.get(editorViewCtx)
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to))
  )
}

function pressKey(editor: Editor, key: string, init: KeyboardEventInit = {}) {
  const view = editor.ctx.get(editorViewCtx)
  const event = new KeyboardEvent('keydown', { key, ...init })
  return view.someProp('handleKeyDown', (handle) => handle(view, event))
}

function typeText(editor: Editor, text: string) {
  const view = editor.ctx.get(editorViewCtx)
  for (const char of text) {
    const { from, to } = view.state.selection
    const insert = () => view.state.tr.insertText(char, from, to)
    const handled = view.someProp('handleTextInput', (handle) =>
      handle(view, from, to, char, insert)
    )
    if (!handled) view.dispatch(insert())
  }
}

// A code block holds text only, so a break in it is a newline character.
describe('the line breaks of a block that turns into a code block', () => {
  const toCodeBlock = (markdown: string, pos = 1) =>
    withEditor(markdown, (editor) => {
      select(editor, pos)
      editor.action(callCommand(createCodeBlockCommand.key))
      return editor.action(getMarkdown())
    })

  it.each([
    ['soft breaks', 'npm install\nnpm test\nnpm run build\n'],
    ['hard breaks', 'npm install\\\nnpm test\\\nnpm run build\n'],
    ['breaks in a mark', '**npm install\nnpm** test\\\n*npm run build*\n'],
    ['breaks in a heading', 'npm install\nnpm test\\\nnpm run build\n===\n'],
  ])('keeps %s', async (_, markdown) => {
    expect(await toCodeBlock(markdown)).toBe(
      '```\nnpm install\nnpm test\nnpm run build\n```\n'
    )
  })

  it('keeps them in a list item', async () => {
    expect(await toCodeBlock('* item\n\n  a\n  b\n', 9)).toBe(
      '* item\n\n  ```\n  a\n  b\n  ```\n'
    )
  })

  it('keeps them in every selected block', async () => {
    const markdown = await withEditor('a\nb\n\nc\\\nd\n', (editor) => {
      const view = editor.ctx.get(editorViewCtx)
      view.dispatch(
        view.state.tr.setSelection(new AllSelection(view.state.doc))
      )
      editor.action(callCommand(createCodeBlockCommand.key))
      return editor.action(getMarkdown())
    })
    expect(markdown).toBe('```\na\nb\n```\n\n```\nc\nd\n```\n')
  })

  it('keeps them with the shortcut', async () => {
    const markdown = await withEditor('a\nb\n', (editor) => {
      select(editor, 1)
      pressKey(editor, 'c', { ctrlKey: true, altKey: true })
      return editor.action(getMarkdown())
    })
    expect(markdown).toBe('```\na\nb\n```\n')
  })

  it('keeps them with the input rule', async () => {
    const markdown = await withEditor('a\nb\\\nc\n', (editor) => {
      select(editor, 1)
      typeText(editor, '```js ')
      return editor.action(getMarkdown())
    })
    expect(markdown).toBe('```js\na\nb\nc\n```\n')
  })

  it('keeps them with setBlockTypeCommand', async () => {
    const markdown = await withEditor('a\nb\n', (editor) => {
      select(editor, 1)
      const nodeType =
        editor.ctx.get(editorViewCtx).state.schema.nodes.code_block!
      editor.action(callCommand(setBlockTypeCommand.key, { nodeType }))
      return editor.action(getMarkdown())
    })
    expect(markdown).toBe('```\na\nb\n```\n')
  })

  it('keeps them when Delete joins the block to a code block', async () => {
    const markdown = await withEditor('```\na\n```\n\nb\nc\n', (editor) => {
      select(editor, 2)
      pressKey(editor, 'Delete')
      return editor.action(getMarkdown())
    })
    expect(markdown).toBe('```\nab\nc\n```\n')
  })
})

describe('the lines of a code block that turns into another block', () => {
  const turnInto = (
    code: string,
    command: Parameters<typeof callCommand>[0],
    payload?: unknown
  ) =>
    withEditor('```\n```\n', (editor) => {
      const view = editor.ctx.get(editorViewCtx)
      view.dispatch(view.state.tr.insertText(code, 1))
      editor.action(callCommand(command, payload))
      const markdown = editor.action(getMarkdown())
      const { doc } = view.state
      expect(() => doc.check()).not.toThrow()
      return { doc, markdown, reopened: editor.ctx.get(parserCtx)(markdown) }
    })

  it('are hard breaks in a paragraph', async () => {
    const { doc, markdown, reopened } = await turnInto(
      'a\n  b\n\n- c',
      turnIntoTextCommand.key
    )
    expect(doc.toString()).toBe(
      'doc(paragraph("a", hardbreak, "  b", hardbreak, hardbreak, "- c"))'
    )
    expect(markdown).toBe('a\\\n&#x20; b\\\n\\\n\\- c\n')
    expect(reopened.eq(doc), markdown).toBe(true)
  })

  it('are hard breaks in a heading', async () => {
    const { doc, markdown, reopened } = await turnInto(
      'a\nb',
      wrapInHeadingCommand.key,
      2
    )
    expect(doc.toString()).toBe('doc(heading("a", hardbreak, "b"))')
    expect(reopened.toString()).toBe(doc.toString())
    expect(reopened.firstChild!.attrs.level, markdown).toBe(2)
  })

  it.each([1, 2, 3])(
    'leave no backslash when %i line breaks end the code',
    async (count) => {
      const code = `a${'\n'.repeat(count)}`
      const text = await turnInto(code, turnIntoTextCommand.key)
      expect(text.markdown).toBe('a\n')

      const heading = await turnInto(code, wrapInHeadingCommand.key, 1)
      expect(heading.markdown).toBe('# a\n')
    }
  )

  it.each(['a\n  ', 'a\n \n', 'a\n\t\n  '])(
    'leave no backslash when blank lines end the code: %j',
    async (code) => {
      const text = await turnInto(code, turnIntoTextCommand.key)
      expect(text.reopened.toString()).toBe('doc(paragraph("a"))')

      const heading = await turnInto(code, wrapInHeadingCommand.key, 1)
      expect(heading.reopened.toString()).toBe('doc(heading("a"))')
    }
  )

  it.each(['\n', '\n\n', '\n  \n'])(
    'leave an empty paragraph when the code has no text: %j',
    async (code) => {
      const text = await turnInto(code, turnIntoTextCommand.key)
      expect(text.markdown).toBe('<br />\n')
      expect(text.reopened.toString()).toBe('doc(paragraph)')
    }
  )

  it('are single breaks when the markdown has CRLF line ends', async () => {
    const markdown = await withEditor('```\r\na\r\nb\r\n```\r\n', (editor) => {
      select(editor, 1)
      editor.action(callCommand(turnIntoTextCommand.key))
      return editor.action(getMarkdown())
    })
    expect(markdown).toBe('a\\\nb\n')
  })

  it('come back when the paragraph turns into a code block', async () => {
    const codeBlock = '```\na\n  b\n\n- c\n```\n'
    const markdown = await withEditor(codeBlock, (editor) => {
      select(editor, 1)
      editor.action(callCommand(turnIntoTextCommand.key))
      editor.action(callCommand(createCodeBlockCommand.key))
      return editor.action(getMarkdown())
    })
    expect(markdown).toBe(codeBlock)
  })
})
