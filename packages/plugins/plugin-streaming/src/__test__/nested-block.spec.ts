import {
  commandsCtx,
  defaultValueCtx,
  Editor,
  editorViewCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { NodeSelection } from '@milkdown/prose/state'
import { getMarkdown } from '@milkdown/utils'
import { describe, expect, it, onTestFinished } from 'vitest'

import type { StreamingConfig } from '../types'

import {
  endStreamingCmd,
  pushChunkCmd,
  startStreamingCmd,
  streaming,
  streamingConfig,
} from '..'

/// A flush runs at each push, with no timer. The editor is destroyed when
/// the test that made it ends.
async function createEditor(value: string, config?: Partial<StreamingConfig>) {
  const editor = Editor.make()
    .config((ctx) => {
      ctx.set(defaultValueCtx, value)
      ctx.update(streamingConfig.key, (prev) => ({
        ...prev,
        throttleMs: 0,
        scrollFollow: false,
        ...config,
      }))
    })
    .use(commonmark)
    .use(streaming)
  onTestFinished(async () => {
    await editor.destroy()
  })
  await editor.create()
  return editor
}

const call = (editor: Editor, key: any, payload?: unknown): boolean =>
  editor.ctx.get(commandsCtx).call(key, payload)
const markdownOf = (editor: Editor) => editor.action(getMarkdown())

/// Select the first node of `typeName` with a `NodeSelection`.
function selectNode(editor: Editor, typeName: string) {
  const view = editor.ctx.get(editorViewCtx)
  let pos = -1
  view.state.doc.descendants((node, p) => {
    if (pos >= 0) return false
    if (node.type.name === typeName) pos = p
    return true
  })
  expect(pos).toBeGreaterThanOrEqual(0)
  view.dispatch(
    view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos))
  )
}

function stream(editor: Editor, chunks: string[]) {
  expect(call(editor, startStreamingCmd.key, { insertAt: 'selection' })).toBe(
    true
  )
  for (const chunk of chunks) {
    expect(call(editor, pushChunkCmd.key, { chunk })).toBe(true)
  }
  expect(call(editor, endStreamingCmd.key)).toBe(true)
}

describe('stream that replaces a block in a container', () => {
  it('replaces a block in a blockquote', async () => {
    const editor = await createEditor('> a\n>\n> ---\n>\n> b\n')
    selectNode(editor, 'hr')
    stream(editor, ['one', ' t', 'wo'])
    expect(markdownOf(editor)).toBe('> a\n>\n> one two\n>\n> b\n')
  })

  it('replaces a block in a list item', async () => {
    const editor = await createEditor('- a\n\n  ---\n- b\n')
    selectNode(editor, 'hr')
    stream(editor, ['one', ' t', 'wo'])
    expect(markdownOf(editor)).toBe('- a\n\n  one two\n- b\n')
  })

  it('replaces a block in a blockquote with many blocks', async () => {
    const editor = await createEditor('> a\n>\n> ---\n>\n> b\n')
    selectNode(editor, 'hr')
    stream(editor, ['one', '\n\ntwo', '\n\n# three'])
    expect(markdownOf(editor)).toBe(
      '> a\n>\n> one\n>\n> two\n>\n> # three\n>\n> b\n'
    )
  })

  it('replaces a block in a list item with many blocks', async () => {
    const editor = await createEditor('- a\n\n  ---\n- b\n')
    selectNode(editor, 'hr')
    stream(editor, ['one', '\n\ntwo', '\n\n# three'])
    expect(markdownOf(editor)).toBe('- a\n\n  one\n\n  two\n\n  # three\n- b\n')
  })

  it('replaces a block in a blockquote with plain text', async () => {
    const editor = await createEditor('> a\n>\n> ---\n>\n> b\n', {
      insertStrategy: () => ({ type: 'plain-text' }),
    })
    selectNode(editor, 'hr')
    stream(editor, ['one', ' t', 'wo'])
    expect(markdownOf(editor)).toBe('> a\n>\n> one two\n>\n> b\n')
  })
})
