import type { Ctx } from '@milkdown/ctx'

import { defaultValueCtx, Editor } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { EditorState } from '@milkdown/prose/state'
import { describe, expect, it } from 'vitest'

import type { FrontmatterOptions } from '..'

import { frontmatter, getFrontmatter, remarkFrontmatterPlugin } from '..'
import { viewOf, withEditor } from './test-utils'

const read = (markdown: string, options?: FrontmatterOptions) =>
  withEditor(markdown, (editor) => editor.action(getFrontmatter()), {
    config: (ctx: Ctx) => {
      if (options) ctx.set(remarkFrontmatterPlugin.options.key, options)
    },
  })

describe('getFrontmatter', () => {
  it('gives null when there is no frontmatter', async () => {
    expect(await read('body\n')).toBeNull()
    expect(await read('')).toBeNull()
    // A TOML fence is text when the options do not give TOML.
    expect(await read('+++\na = 1\n+++\n')).toBeNull()
  })

  it('gives an empty value for an empty frontmatter', async () => {
    expect(await read('---\n---\n')).toEqual({ format: 'yaml', value: '' })
  })

  it('gives the text of a YAML frontmatter', async () => {
    expect(
      await read('---\n# note\ntitle:   a  \n\ntags: [a]\n---\n\nbody\n')
    ).toEqual({ format: 'yaml', value: '# note\ntitle:   a  \n\ntags: [a]' })
  })

  it('gives the text of a TOML frontmatter', async () => {
    expect(await read('+++\na = 1\n+++\n', ['yaml', 'toml'])).toEqual({
      format: 'toml',
      value: 'a = 1',
    })
  })

  it('gives the text of a custom frontmatter', async () => {
    const custom = { type: 'custom', fence: { open: '<<<', close: '>>>' } }
    expect(await read('<<<\na: 1\n>>>\n\nbody\n', [custom])).toEqual({
      format: 'custom',
      value: 'a: 1',
    })
  })

  it('follows the changes of the document', async () => {
    const result = await withEditor('---\na: 1\n---\n', (editor) => {
      const view = viewOf(editor)
      view.dispatch(view.state.tr.insertText('2', 4, 5))
      return editor.action(getFrontmatter())
    })
    expect(result).toEqual({ format: 'yaml', value: 'a: 2' })
  })

  // `view.updateState` does not go through the plugins of the editor,
  // so `editorStateCtx` keeps the old state.
  it('follows a state that the host gives to the view', async () => {
    const result = await withEditor('---\na: 1\n---\n', (editor) => {
      const view = viewOf(editor)
      const { schema } = view.state
      const doc = schema.topNodeType.create(null, [
        schema.nodes.frontmatter!.create(
          { format: 'yaml' },
          schema.text('b: 2')
        ),
        schema.nodes.paragraph!.create(),
      ])
      view.updateState(EditorState.create({ schema, doc }))
      return editor.action(getFrontmatter())
    })
    expect(result).toEqual({ format: 'yaml', value: 'b: 2' })
  })

  it('reads an editor with no view', async () => {
    const editor = Editor.make()
      .enableView(false)
      .config((ctx) => ctx.set(defaultValueCtx, '---\na: 1\n---\n\nbody\n'))
      .use(commonmark)
      .use(frontmatter)
    await editor.create()
    try {
      expect(editor.action(getFrontmatter())).toEqual({
        format: 'yaml',
        value: 'a: 1',
      })
    } finally {
      await editor.destroy().catch(() => {})
    }
  })

  it('throws in an editor with no frontmatter plugins', async () => {
    await expect(
      withEditor('body\n', (editor) => editor.action(getFrontmatter()), {
        plugins: [commonmark],
      })
    ).rejects.toThrow()
  })
})
