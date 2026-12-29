import type { MilkdownPlugin } from '@milkdown/ctx'
import type { EditorView } from '@milkdown/prose/view'

import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  serializerCtx,
} from '@milkdown/core'
import { mdx } from '@milkdown/plugin-mdx'
import { commonmark } from '@milkdown/preset-commonmark'
import { gfm } from '@milkdown/preset-gfm'
import { TextSelection } from '@milkdown/prose/state'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { automd } from '..'

// The sync runs in the next frame. The tests run each frame by hand.
let frames: Map<number, FrameRequestCallback>

beforeEach(() => {
  frames = new Map()
  let id = 0
  vi.stubGlobal('requestAnimationFrame', (run: FrameRequestCallback) => {
    id += 1
    frames.set(id, run)
    return id
  })
  vi.stubGlobal('cancelAnimationFrame', (frame: number) => {
    frames.delete(frame)
  })
})

afterEach(() => {
  vi.unstubAllGlobals()
})

function runFrames() {
  while (frames.size > 0) {
    const pending = [...frames.values()]
    frames.clear()
    pending.forEach((run) => run(0))
  }
}

async function createEditor(markdown: string, plugins: MilkdownPlugin[] = []) {
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, markdown)
    })
    .use(commonmark)
    .use(gfm)
    .use(plugins)
    .use(automd)
  await editor.create()

  const view = editor.ctx.get(editorViewCtx)
  // jsdom gives no focus to a contenteditable element.
  view.hasFocus = () => true

  const end = view.state.doc.firstChild?.nodeSize ?? 2
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, end - 1))
  )
  runFrames()

  return { editor, view }
}

// Type one character at a time, as a user does. The input rules get each
// character first. A frame passes after each character.
function type(view: EditorView, text: string) {
  for (const char of text) {
    const { from, to } = view.state.selection
    const insert = () => view.state.tr.insertText(char, from, to)
    const handled = view.someProp('handleTextInput', (handle) =>
      handle(view, from, to, char, insert)
    )
    if (!handled) view.dispatch(insert())
    runFrames()
  }
}

describe('a strong mark typed one character at a time', () => {
  it.each([
    ['at the start', '', '**bold**', 'bold'],
    ['after a space', 'text', ' **bold**', 'bold'],
    ['with underscores', 'text', ' __bold__', 'bold'],
    ['after a CJK punctuation', '剧情', '，**重点**', '重点'],
  ])('%s', async (_name, start, typed, text) => {
    const { editor, view } = await createEditor(start)

    type(view, typed)

    const strong = view.dom.querySelectorAll('strong')
    expect(strong).toHaveLength(1)
    expect(strong[0]?.textContent).toBe(text)
    expect(view.dom.querySelectorAll('em')).toHaveLength(0)
    expect(editor.ctx.get(serializerCtx)(view.state.doc)).toBe(
      `${start}${typed}\n`
    )

    await editor.destroy()
  })

  it.each([
    ['in the middle', 'text', ' **bold *em* bold**', 'text **bold *em* bold**'],
    // The serializer writes `_` for an emphasis at the end of a strong mark.
    ['at the end', 'text', ' **bold *em***', 'text **bold _em_**'],
  ])('around an emphasis %s', async (_name, start, typed, markdown) => {
    const { editor, view } = await createEditor(start)

    type(view, typed)

    const em = view.dom.querySelector('em')
    expect(em?.textContent).toBe('em')
    expect(em?.closest('strong') ?? em?.querySelector('strong')).not.toBeNull()
    expect(editor.ctx.get(serializerCtx)(view.state.doc)).toBe(`${markdown}\n`)

    await editor.destroy()
  })

  it('after an inline node that holds text', async () => {
    const { editor, view } = await createEditor('<Tag>x</Tag>', mdx)

    type(view, ' **bold**')

    expect(view.dom.querySelector('strong')?.textContent).toBe('bold')
    expect(view.dom.querySelectorAll('em')).toHaveLength(0)

    await editor.destroy()
  })

  it('keeps the text as it is before the last marker', async () => {
    const { editor, view } = await createEditor('text')

    type(view, ' **bold*')

    expect(view.dom.querySelectorAll('em')).toHaveLength(0)
    expect(view.state.doc.firstChild?.textContent).toBe('text **bold*')

    await editor.destroy()
  })

  it('syncs when the user types a character after the marker', async () => {
    const { editor, view } = await createEditor('text')

    type(view, ' **bold* ')

    expect(view.dom.querySelector('em')?.textContent).toBe('bold')
    expect(view.state.doc.firstChild?.textContent).toBe('text *bold ')

    await editor.destroy()
  })
})

describe('text that only looks like a half-typed strong mark', () => {
  it('reads an emphasis that holds a literal pair', async () => {
    const { editor, view } = await createEditor('x')

    type(view, ' *2**3*')

    expect(view.dom.querySelector('em')?.textContent).toBe('2**3')

    await editor.destroy()
  })

  it('reads an emphasis after a code span that holds a pair', async () => {
    const { editor, view } = await createEditor('`**`')

    type(view, '*bold*')

    expect(view.dom.querySelector('code')?.textContent).toBe('**')
    expect(view.dom.querySelector('em')?.textContent).toBe('bold')

    await editor.destroy()
  })

  it('reads an emphasis after an inline node that ends with a marker', async () => {
    const { editor, view } = await createEditor('<Tag>x \\*</Tag>', mdx)

    type(view, '*bold*')

    expect(view.dom.querySelector('em')?.textContent).toBe('bold')

    await editor.destroy()
  })

  it('reads a strong mark that holds a literal marker', async () => {
    const { editor, view } = await createEditor('x')

    type(view, ' **a*b**')

    expect(view.dom.querySelector('strong')?.textContent).toBe('a*b')
    expect(view.dom.querySelectorAll('em')).toHaveLength(0)

    await editor.destroy()
  })
})
