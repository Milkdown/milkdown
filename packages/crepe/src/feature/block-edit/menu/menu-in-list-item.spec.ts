import { editorViewCtx } from '@milkdown/kit/core'
import { TextSelection } from '@milkdown/kit/prose/state'
import { afterEach, describe, expect, test, vi } from 'vitest'

import { Crepe } from '../../../core'
import { getGroups } from './config'

// jsdom has no IntersectionObserver. A code block waits for one before it
// mounts its editor, so a stub that never fires keeps the block unmounted.
vi.stubGlobal(
  'IntersectionObserver',
  class {
    observe() {}
    unobserve() {}
    disconnect() {}
  }
)

// The add button of the block handle can open the menu for an empty
// paragraph in a list item. Every item of the menu has to work there.
describe('slash menu item in a list item', () => {
  afterEach(() => {
    document.body.replaceChildren()
  })

  // The markdown after the item ran and an `X` was typed.
  const cases = [
    ['text', '- a\n\n  X\n'],
    ['h1', '- a\n  # X\n'],
    ['h2', '- a\n  ## X\n'],
    ['h3', '- a\n  ### X\n'],
    ['h4', '- a\n  #### X\n'],
    ['h5', '- a\n  ##### X\n'],
    ['h6', '- a\n  ###### X\n'],
    ['quote', '- a\n  > X\n'],
    ['bullet-list', '- a\n  - X\n'],
    ['ordered-list', '- a\n  1. X\n'],
    ['task-list', '- a\n  - [ ] X\n'],
    ['code', '- a\n  ```\n  X\n  ```\n'],
    [
      'table',
      '- a\n  | X  |    |    |\n  | :- | :- | :- |\n  |    |    |    |\n  |    |    |    |\n',
    ],
    // These items add a block that holds no text. The caret moves on to
    // the next text block, which is after the list.
    ['divider', '- a\n  ***\n\nX\n'],
    ['image', '- a\n\n  ![1.00]()\n\nX\n'],
    ['math', '- a\n  $$\n  $$\n\nX\n'],
    // The frontmatter goes to the start of the document, and the caret
    // goes into it. The empty paragraph of the slash goes away.
    ['frontmatter', '---\nX\n---\n\n- a\n'],
  ] as const

  test('has a case for every item of the menu', async () => {
    const crepe = new Crepe()
    await crepe.create()
    const { groups } = getGroups('', undefined, crepe.editor.ctx)
    const keys = groups.flatMap((group) => group.items.map((item) => item.key))

    expect(cases.map(([key]) => key).sort()).toEqual(keys.sort())
    await crepe.destroy()
  })

  test.each(cases)('%s', async (key, markdown) => {
    const crepe = new Crepe({ defaultValue: '- a\n' })
    await crepe.create()
    const { ctx } = crepe.editor
    const view = ctx.get(editorViewCtx)

    // An empty paragraph after the text of the item, with the caret in it.
    const end = view.state.doc.firstChild!.firstChild!.nodeSize
    const tr = view.state.tr.insert(
      end,
      view.state.schema.nodes.paragraph!.create()
    )
    view.dispatch(tr.setSelection(TextSelection.create(tr.doc, end + 1)))

    const item = getGroups('', undefined, ctx)
      .groups.flatMap((group) => group.items)
      .find((item) => item.key === key)
    expect(item?.onRun).toBeTypeOf('function')
    item?.onRun?.(ctx)
    view.dispatch(view.state.tr.insertText('X'))

    expect(crepe.getMarkdown()).toBe(markdown)
    await crepe.destroy()
  })
})
