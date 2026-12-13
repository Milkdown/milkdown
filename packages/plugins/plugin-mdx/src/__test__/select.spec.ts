import type { Editor } from '@milkdown/core'
import type { EditorView } from '@milkdown/prose/view'

import { NodeSelection, TextSelection } from '@milkdown/prose/state'
import { describe, expect, it } from 'vitest'

import type { MdxComponentRender } from '..'

import { mdxComponentsConfig } from '..'
import { viewOf, withEditor } from './test-utils'

const leaf: MdxComponentRender = ({ inline }) => ({
  dom: document.createElement(inline ? 'span' : 'div'),
})

const config = (ctx: Editor['ctx']) =>
  ctx.set(mdxComponentsConfig.key, {
    components: {
      Chart: { content: 'none', render: leaf },
      Icon: { content: 'inline', render: leaf },
    },
  })

function posOf(view: EditorView, name: string) {
  let found = -1
  view.state.doc.descendants((node, pos) => {
    if (found < 0 && node.attrs.name === name) found = pos
    return found < 0
  })
  return found
}

// A click on the node at `nodePos`, as the editor tells its plugins.
function clickOn(
  view: EditorView,
  nodePos: number,
  direct = true,
  init: MouseEventInit = {}
) {
  const node = view.state.doc.nodeAt(nodePos)!
  const event = new MouseEvent('click', init)
  return !!view.someProp('handleClickOn', (handle) =>
    handle(view, nodePos, node, nodePos, event, direct)
  )
}

describe('click on an mdx element', () => {
  it('selects an element between blocks whose view shows no content', async () => {
    await withEditor(
      'before\n\n<Chart />\n\nafter\n',
      (editor) => {
        const view = viewOf(editor)
        const pos = posOf(view, 'Chart')

        expect(clickOn(view, pos)).toBe(true)
        const { selection } = view.state
        expect(selection).toBeInstanceOf(NodeSelection)
        expect(selection.from).toBe(pos)
      },
      { config }
    )
  })

  it('selects an element in a line whose view shows no content', async () => {
    await withEditor(
      'a <Icon /> b\n',
      (editor) => {
        const view = viewOf(editor)
        const pos = posOf(view, 'Icon')

        expect(clickOn(view, pos)).toBe(true)
        expect(view.state.selection).toBeInstanceOf(NodeSelection)
        expect(view.state.selection.from).toBe(pos)
      },
      { config }
    )
  })

  it('leaves an element whose view shows its content', async () => {
    await withEditor('<Callout>\n  text\n</Callout>\n', (editor) => {
      const view = viewOf(editor)
      const before = view.state.selection

      expect(clickOn(view, posOf(view, 'Callout'))).toBe(false)
      expect(view.state.selection.eq(before)).toBe(true)
    })
  })

  it('leaves a click that is on a node in the element', async () => {
    await withEditor(
      '<Chart />\n',
      (editor) => {
        const view = viewOf(editor)

        expect(clickOn(view, posOf(view, 'Chart'), false)).toBe(false)
        expect(view.state.selection).not.toBeInstanceOf(NodeSelection)
      },
      { config }
    )
  })

  it('leaves a click with the key that selects the node around', async () => {
    await withEditor(
      'a <Icon /> b\n',
      (editor) => {
        const view = viewOf(editor)
        const pos = posOf(view, 'Icon')
        const before = view.state.selection

        // The key is Meta on a Mac and Ctrl elsewhere. The editor has
        // the click then.
        const init = { metaKey: true, ctrlKey: true }
        expect(clickOn(view, pos, true, init)).toBe(false)
        expect(view.state.selection.eq(before)).toBe(true)
      },
      { config }
    )
  })

  it('leaves a click with Shift', async () => {
    await withEditor(
      'a <Icon /> b\n',
      (editor) => {
        const view = viewOf(editor)
        const pos = posOf(view, 'Icon')
        const before = view.state.selection

        expect(clickOn(view, pos, true, { shiftKey: true })).toBe(false)
        expect(view.state.selection.eq(before)).toBe(true)
      },
      { config }
    )
  })

  it('leaves a node of another type', async () => {
    await withEditor(
      'text\n\n<Chart />\n',
      (editor) => {
        const view = viewOf(editor)

        expect(clickOn(view, 0)).toBe(false)
        expect(view.state.selection).toBeInstanceOf(TextSelection)
      },
      { config }
    )
  })
})
