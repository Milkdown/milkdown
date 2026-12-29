import type { Editor } from '@milkdown/core'
import type { Ctx } from '@milkdown/ctx'

import { editorViewCtx, schemaCtx } from '@milkdown/core'
import { Node } from '@milkdown/prose/model'
import { outline } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import { commonmark, getHeadingIds, headingIdGenerator } from '..'
import { withEditor } from './test-utils'

const viewOf = (editor: Editor) => editor.ctx.get(editorViewCtx)
const domIds = (editor: Editor) =>
  Array.from(viewOf(editor).dom.querySelectorAll('h1,h2,h3')).map((el) => el.id)
const idsOf = (editor: Editor) => [...getHeadingIds(viewOf(editor).state)]

describe('syncHeadingIdPlugin', () => {
  it('gives the ids to the DOM, the outline and the reader', async () => {
    await withEditor('# One Two\n\ntext\n\n> ## Quoted\n', (editor) => {
      expect(domIds(editor)).toEqual(['one-two', 'quoted'])
      expect(idsOf(editor)).toEqual([
        [0, 'one-two'],
        [16, 'quoted'],
      ])
      expect(editor.action(outline())).toEqual([
        { text: 'One Two', level: 1, id: 'one-two' },
        { text: 'Quoted', level: 2, id: 'quoted' },
      ])
    })
  })

  it('adds a suffix to an id that is there before', async () => {
    const markdown = '# A\n\n# A\n\n## constructor\n\n# A\n'
    await withEditor(markdown, (editor) => {
      expect(domIds(editor)).toEqual(['a', 'a-#2', 'constructor', 'a-#3'])
    })
  })

  it('follows an edit in the same update, with one transaction', async () => {
    await withEditor('# A\n\n# A\n', (editor) => {
      const view = viewOf(editor)
      let count = 0
      view.setProps({
        dispatchTransaction: (tr) => {
          count++
          view.updateState(view.state.apply(tr))
        },
      })
      view.dispatch(view.state.tr.insertText('B', 2))
      expect(domIds(editor)).toEqual(['ab', 'a'])
      expect(count).toBe(1)
    })
  })

  it('gives the ids of a new editor after each kind of edit', async () => {
    const markdown = '# A\n\ntext\n\n> # A\n\n# B\n\n# A\n'
    await withEditor(markdown, async (editor) => {
      const view = viewOf(editor)
      const check = async () => {
        const json = JSON.stringify(view.state.doc)
        await withEditor('', (other) => {
          const { schema, tr } = viewOf(other).state
          const { content } = Node.fromJSON(schema, JSON.parse(json))
          viewOf(other).dispatch(
            tr.replaceWith(0, tr.doc.content.size, content)
          )
          expect(idsOf(editor)).toEqual(idsOf(other))
          expect(domIds(editor)).toEqual(domIds(other))
          expect(domIds(editor)).toEqual(idsOf(editor).map(([, id]) => id))
        })
      }
      // Type in the first heading, delete it, change a heading to a
      // paragraph, join two blocks, and add a heading at the start.
      view.dispatch(view.state.tr.insertText('B', 2))
      await check()
      view.dispatch(view.state.tr.delete(0, 4))
      await check()
      const { heading, paragraph } = view.state.schema.nodes
      const last = view.state.doc.content.size - 2
      view.dispatch(view.state.tr.setBlockType(last, last, paragraph!))
      await check()
      view.dispatch(
        view.state.tr.insert(
          0,
          heading!.create(null, view.state.schema.text('A'))
        )
      )
      await check()
      view.dispatch(view.state.tr.setBlockType(5, 5, heading!))
      await check()
      view.dispatch(view.state.tr.join(3))
      await check()
    })
  })

  it('gives no id to a heading with no text', async () => {
    await withEditor('# \n\n# A\n', (editor) => {
      expect(viewOf(editor).dom.querySelector('h1')!.hasAttribute('id')).toBe(
        false
      )
      expect(editor.action(outline()).map(({ id }) => id)).toEqual(['', 'a'])
    })
  })

  it('uses the headingIdGenerator', async () => {
    await withEditor(
      '# A\n',
      (editor) => expect(domIds(editor)).toEqual(['x-A']),
      [
        commonmark,
        (ctx: Ctx) => () =>
          ctx.set(headingIdGenerator.key, (node) => `x-${node.textContent}`),
      ].flat()
    )
  })

  it('reads a document that still has the id attribute', async () => {
    await withEditor('', (editor) => {
      const doc = Node.fromJSON(editor.ctx.get(schemaCtx), {
        type: 'doc',
        content: [
          {
            type: 'heading',
            attrs: { id: 'old', level: 2 },
            content: [{ type: 'text', text: 'A' }],
          },
        ],
      })
      expect(doc.firstChild!.attrs).toEqual({ level: 2 })
    })
  })
})
