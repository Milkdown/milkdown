import { defaultValueCtx, Editor, editorViewCtx } from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { imageBlockConfig } from '../config'
import { remarkImageBlockPlugin } from '../remark-plugin'
import { imageBlockSchema } from '../schema'

/// Load `markdown` into an editor with image blocks that are resizable or
/// not, and give back the first block and the markdown the editor writes.
async function load(markdown: string, resizable: boolean) {
  const editor = Editor.make()
  editor.config((ctx) => {
    ctx.set(defaultValueCtx, markdown)
    ctx.update(imageBlockConfig.key, (value) => ({ ...value, resizable }))
  })
  editor
    .use(commonmark)
    .use(remarkImageBlockPlugin)
    .use(imageBlockSchema)
    .use(imageBlockConfig)
  await editor.create()
  try {
    return editor.action((ctx) => ({
      block: ctx.get(editorViewCtx).state.doc.firstChild!,
      markdown: getMarkdown()(ctx),
    }))
  } finally {
    await editor.destroy().catch(() => {})
  }
}

describe('an image block that is not resizable', () => {
  it.each(['![A red barn|0.75](a.png)', '![0.75](a.png)', '![2024](a.png)'])(
    'keeps the alt of %s as text and writes it back',
    async (markdown) => {
      const { block, markdown: written } = await load(`${markdown}\n`, false)
      expect(block.type.name).toBe('image-block')
      expect(block.attrs.alt).toBe(markdown.slice(2, markdown.indexOf(']')))
      expect(block.attrs.ratio).toBe(1)
      expect(written).toBe(`${markdown}\n`)
    }
  )

  it('writes an image with no alt with an empty alt', async () => {
    const { markdown } = await load('![](a.png)\n', false)
    expect(markdown).toBe('![](a.png)\n')
  })
})

describe('a resizable image block', () => {
  it('reads the ratio from the alt', async () => {
    const { block, markdown } = await load('![A red barn|0.75](a.png)\n', true)
    expect(block.attrs.alt).toBe('A red barn')
    expect(block.attrs.ratio).toBe(0.75)
    expect(markdown).toBe('![A red barn|0.75](a.png)\n')
  })
})
