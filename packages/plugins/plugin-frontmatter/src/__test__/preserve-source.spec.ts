import type { Editor } from '@milkdown/core'

import { preserveSourceCtx } from '@milkdown/core'
import { describe, expect, it } from 'vitest'

import { docOf, markdownOf, viewOf, withEditor } from './test-utils'

const options = {
  config: (ctx: Editor['ctx']) => ctx.set(preserveSourceCtx, true),
}

// Type at the end of the top-level block at `index`.
function typeIn(editor: Editor, index: number, text: string) {
  const view = viewOf(editor)
  const { doc } = view.state
  let pos = 0
  for (let i = 0; i < index; i++) pos += doc.child(i).nodeSize
  pos += doc.child(index).nodeSize - 1
  view.dispatch(view.state.tr.insertText(text, pos))
}

// The frontmatter and the body have text that the serializer rewrites:
// spaces after the fences, a `-` list, and more blank lines.
const value = '# comment\ntitle:    a   \n\ntags: [\n  a,\n  b\n]'
const matter = `---  \n${value}\n---  `
const body = '- one\n- two\n\n\n\nSome   *text*  here'
const source = `${matter}\n\n\n${body}\n\n`

describe('frontmatter with source preservation', () => {
  it('keeps the text of a document that is not edited', async () => {
    expect(await withEditor(source, markdownOf, options)).toBe(source)
  })

  it('keeps the text of an empty frontmatter', async () => {
    const markdown = '---\n---\n\n\n- a\n'
    expect(await withEditor(markdown, markdownOf, options)).toBe(markdown)
  })

  // The blank lines between a kept block and a block that is written
  // again are the ones that the serializer writes. That is how source
  // preservation works for every block.
  it('keeps the frontmatter when only the last block is edited', async () => {
    const result = await withEditor(
      source,
      (editor) => {
        typeIn(editor, 2, '!')
        return { doc: docOf(editor), markdown: markdownOf(editor) }
      },
      options
    )
    expect(result.doc).toContain('"  here!"')
    expect(result.markdown).toBe(
      `${matter}\n\n\n- one\n- two\n\nSome   *text*  here!\n\n`
    )
  })

  it('keeps the frontmatter when the block after it is edited', async () => {
    const result = await withEditor(
      source,
      (editor) => {
        // The end of the text of the second item.
        const view = viewOf(editor)
        const list = view.state.doc.child(1)
        const pos = view.state.doc.child(0).nodeSize + list.nodeSize - 3
        view.dispatch(view.state.tr.insertText('!', pos))
        return markdownOf(editor)
      },
      options
    )
    expect(result).toBe(`${matter}\n\n- one\n- two!\n\nSome   *text*  here\n\n`)
  })

  it('keeps the body when only the frontmatter is edited', async () => {
    const result = await withEditor(
      source,
      (editor) => {
        typeIn(editor, 0, '\nnew: 1')
        return markdownOf(editor)
      },
      options
    )
    expect(result).toBe(`---\n${value}\nnew: 1\n---\n\n${body}\n\n`)
  })
})
