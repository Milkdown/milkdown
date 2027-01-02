import '@testing-library/jest-dom/vitest'
import { Editor, editorViewCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { TextSelection } from '@milkdown/prose/state'
import { getMarkdown } from '@milkdown/utils'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'

import { gfm } from '..'

// The strikethrough input rule goes through the same `markRule` helper as the
// CommonMark marks, so it follows the same inline code boundary policy.

async function createEditor() {
  const editor = Editor.make()
  editor.use(commonmark)
  editor.use(gfm)
  await editor.create()
  return editor
}

// Moving the caret drops the stored marks, so the input rule can no longer rely
// on them to tell whether the next character lands inside an inline code span.
function moveCaret(editor: Editor, pos?: number) {
  const view = editor.ctx.get(editorViewCtx)
  const { state } = view
  view.dispatch(
    state.tr.setSelection(
      TextSelection.create(state.doc, pos ?? state.selection.from)
    )
  )
}

describe('strikethrough input rule around inline code', () => {
  it('keeps delimiters typed inside an existing inline code literal', async () => {
    const user = userEvent.setup()
    const editor = await createEditor()
    const view = editor.ctx.get(editorViewCtx)

    await user.type(view.dom, '`ab`')
    // put the caret between `a` and `b`, inside the code span
    view.focus()
    moveCaret(editor, 2)
    await user.keyboard('~~x~~')

    expect(editor.action(getMarkdown())).toBe('`a~~x~~b`\n')
  })

  it('still creates a strikethrough around inline code', async () => {
    const user = userEvent.setup()
    const editor = await createEditor()

    await user.type(editor.ctx.get(editorViewCtx).dom, '~~`code`~~')

    expect(editor.action(getMarkdown())).toBe('~~`code`~~\n')
  })

  it('still creates a strikethrough around inline code when the caret moved', async () => {
    const user = userEvent.setup()
    const editor = await createEditor()
    const view = editor.ctx.get(editorViewCtx)

    await user.type(view.dom, '~~`code`')
    moveCaret(editor)
    // `user.type` clicks first, and the click would move the caret again.
    await user.keyboard('~~')

    expect(editor.action(getMarkdown())).toBe('~~`code`~~\n')
  })
})

describe('strikethrough input rule delimiters', () => {
  it.each([
    ['~a~', '~~a~~\n'],
    ['~~a~~', '~~a~~\n'],
    ['~~a b~~', '~~a b~~\n'],
    ['x ~~a~~ y', 'x ~~a~~ y\n'],
    // A tilde run of a different length in the text is text.
    ['~~a~b~~', '~~a\\~b~~\n'],
    ['~a ~ b~', '~~a \\~ b~~\n'],
    ['~a ~~~b~', '~~a \\~\\~\\~b~~\n'],
    ['~a ~~b~', '~~a \\~\\~b~~\n'],
    // The closing delimiter pairs with the nearest opening delimiter.
    ['~5 or ~6~', '\\~5 or ~~6~~\n'],
    // An even number of backslashes does not escape the delimiter.
    ['\\\\~a~', '\\\\\\\\~~a~~\n'],
    // An escaped tilde does not stop a later strikethrough.
    ['\\~a~ or ~b~', '\\\\\\~a\\~ or ~~b~~\n'],
    ['~a \\~b~', '~~a \\\\\\~b~~\n'],
    ['~a\\~~', '~~a\\\\\\~~~\n'],
    ['~~a\\~~~', '~~a\\\\\\~~~\n'],
  ])('creates a strikethrough from %s', async (text, markdown) => {
    const user = userEvent.setup()
    const editor = await createEditor()

    await user.type(editor.ctx.get(editorViewCtx).dom, text)

    expect(editor.action(getMarkdown())).toBe(markdown)
  })

  it.each([
    // A tilde before or after a space does not open or close a strikethrough.
    '~5 or ~6 minutes',
    '~ a ~',
    '~a ~',
    '~ a~',
    // The two tilde runs do not have the same length.
    '~~a~',
    '~~~',
    '~~~~',
    // A backslash escapes the delimiter.
    '\\~a~',
    '~a\\~',
    '\\~~a~~',
    '~~a\\~~',
    '\\~\\~a\\~\\~',
  ])('keeps %s as text', async (text) => {
    const user = userEvent.setup()
    const editor = await createEditor()
    const view = editor.ctx.get(editorViewCtx)

    await user.type(view.dom, text)

    expect(view.state.doc.textContent).toBe(text)
  })

  it.each(['hello ~a~', 'hello ~a\\~~'])(
    'does not change the document for one text input %s',
    async (text) => {
      const user = userEvent.setup()
      const editor = await createEditor()
      const view = editor.ctx.get(editorViewCtx)
      await user.type(view.dom, '0123456789abcdef')

      const handled = view.someProp('handleTextInput', (f) =>
        f(view, 1, 1, text, () => view.state.tr.insertText(text, 1))
      )

      expect(handled).toBeFalsy()
      expect(view.state.doc.textContent).toBe('0123456789abcdef')
    }
  )

  it.each([
    ['~', 'a~'],
    ['~', 'a\\~~'],
    ['~a\\', '~~'],
  ])('keeps all the text when %s is followed by %s', async (before, text) => {
    const user = userEvent.setup()
    const editor = await createEditor()
    const view = editor.ctx.get(editorViewCtx)
    await user.type(view.dom, before)

    const { from } = view.state.selection
    const insert = () => view.state.tr.insertText(text, from)
    const handled = view.someProp('handleTextInput', (f) =>
      f(view, from, from, text, insert)
    )
    if (!handled) view.dispatch(insert())

    expect(view.state.doc.textContent).toBe(before + text)
  })

  it('creates a strikethrough when the two closing tildes come together', async () => {
    const user = userEvent.setup()
    const editor = await createEditor()
    const view = editor.ctx.get(editorViewCtx)
    await user.type(view.dom, '~~a')

    const { from } = view.state.selection
    view.someProp('handleTextInput', (f) =>
      f(view, from, from, '~~', () => view.state.tr.insertText('~~', from))
    )

    expect(editor.action(getMarkdown())).toBe('~~a~~\n')
  })

  it('ignores a backslash at the end of inline code', async () => {
    const user = userEvent.setup()
    const editor = await createEditor()
    const view = editor.ctx.get(editorViewCtx)

    await user.type(view.dom, '~`C:\\`')
    moveCaret(editor)
    await user.keyboard('~')

    expect(editor.action(getMarkdown())).toBe('~~`C:\\`~~\n')
  })

  it('ignores a tilde inside inline code when it finds the opening delimiter', async () => {
    const user = userEvent.setup()
    const editor = await createEditor()
    const view = editor.ctx.get(editorViewCtx)

    await user.type(view.dom, '~see `a ~b`')
    moveCaret(editor)
    await user.keyboard('~')

    expect(editor.action(getMarkdown())).toBe('~~see `a ~b`~~\n')
  })

  it.each(['~/path', 'a~', '~a'])(
    'creates a strikethrough around inline code `%s`',
    async (code) => {
      const user = userEvent.setup()
      const editor = await createEditor()
      const view = editor.ctx.get(editorViewCtx)

      await user.type(view.dom, `\`${code}\``)
      moveCaret(editor, 1)
      await user.keyboard('~')
      moveCaret(editor, code.length + 2)
      await user.keyboard('~')

      expect(editor.action(getMarkdown())).toBe(`~~\`${code}\`~~\n`)
    }
  )

  it('creates a strikethrough around inline code with a tilde in a sentence', async () => {
    const user = userEvent.setup()
    const editor = await createEditor()
    const view = editor.ctx.get(editorViewCtx)

    await user.type(view.dom, 'x `a~b`')
    moveCaret(editor, 3)
    await user.keyboard('~')
    moveCaret(editor, 7)
    await user.keyboard('~')

    expect(editor.action(getMarkdown())).toBe('x ~~`a~b`~~\n')
  })
})

describe('strikethrough input rule edges', () => {
  it('keeps a tilde in inline code when a composition ends after it', async () => {
    const user = userEvent.setup()
    const editor = await createEditor()
    const view = editor.ctx.get(editorViewCtx)

    await user.type(view.dom, '`~`')
    moveCaret(editor, 1)
    await user.keyboard('~x')
    moveCaret(editor, view.state.doc.content.size - 1)
    // At the end of a composition, the input rule runs on the text that is
    // already in the document.
    view.dom.dispatchEvent(new CompositionEvent('compositionend'))
    await new Promise((resolve) => setTimeout(resolve))

    expect(editor.action(getMarkdown())).toBe('\\~x`~`\n')
  })

  it('sees a tilde run that starts before the 500 character window', async () => {
    const user = userEvent.setup()
    const editor = await createEditor()
    const view = editor.ctx.get(editorViewCtx)

    const text = `~~~${'a'.repeat(497)}~`
    view.dispatch(view.state.tr.insertText(text, 1))
    view.focus()
    moveCaret(editor, text.length + 1)
    await user.keyboard('~')

    expect(view.state.doc.textContent).toBe(`${text}~`)
  })
})
