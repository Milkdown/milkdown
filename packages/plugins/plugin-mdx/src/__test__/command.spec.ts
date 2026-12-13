import type { Editor } from '@milkdown/core'

import { NodeSelection, TextSelection } from '@milkdown/prose/state'
import { callCommand } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import {
  insertMdxJsxCommand,
  mdxComponentsConfig,
  updateMdxJsxAttributesCommand,
} from '..'
import { markdownOf, viewOf, withEditor } from './test-utils'

const options = {
  config: (ctx: Editor['ctx']) =>
    ctx.set(mdxComponentsConfig.key, {
      components: {
        Callout: {
          content: 'block',
          props: {
            type: {
              type: 'enum',
              options: ['info', 'warning'],
              default: 'info',
            },
            title: { type: 'string' },
          },
        },
        Chart: { content: 'none' },
        Kbd: { content: 'inline' },
      },
    }),
}

const select = (editor: Editor, pos: number) => {
  const view = viewOf(editor)
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, pos))
  )
}

describe('insertMdxJsxCommand', () => {
  it('inserts a component with blocks and puts the cursor in it', async () => {
    await withEditor(
      'a\n\nb\n',
      (editor) => {
        select(editor, 2)
        expect(
          editor.action(
            callCommand(insertMdxJsxCommand.key, { name: 'Callout' })
          )
        ).toBe(true)

        const view = viewOf(editor)
        expect(view.state.doc.toString()).toBe(
          'doc(paragraph("a"), mdx_jsx_flow(paragraph), paragraph("b"))'
        )
        view.dispatch(view.state.tr.insertText('x'))
        expect(markdownOf(editor)).toBe(
          'a\n\n<Callout type="info">\n  x\n</Callout>\n\nb\n'
        )
      },
      options
    )
  })

  it('inserts a component with no content', async () => {
    await withEditor(
      '',
      (editor) => {
        editor.action(
          callCommand(insertMdxJsxCommand.key, {
            name: 'Chart',
            attributes: [{ type: 'mdxJsxAttribute', name: 'src', value: 'a' }],
          })
        )
        expect(markdownOf(editor)).toBe('<Chart src="a" />\n')
      },
      options
    )
  })

  it('inserts an inline component in the line', async () => {
    await withEditor(
      'ab\n',
      (editor) => {
        select(editor, 2)
        editor.action(callCommand(insertMdxJsxCommand.key, { name: 'Kbd' }))
        expect(markdownOf(editor)).toBe('a<Kbd />b\n')
      },
      options
    )
  })

  it('puts the cursor in a component that is inserted in text with marks', async () => {
    await withEditor(
      '**ab**\n',
      (editor) => {
        select(editor, 2)
        editor.action(callCommand(insertMdxJsxCommand.key, { name: 'Callout' }))

        const view = viewOf(editor)
        view.dispatch(view.state.tr.insertText('x'))
        expect(markdownOf(editor)).toBe(
          '**a**\n\n<Callout type="info">\n  x\n</Callout>\n\n**b**\n'
        )
      },
      options
    )
  })

  it('does not insert an inline component where only text goes', async () => {
    await withEditor(
      '```\nab\n```\n',
      (editor) => {
        select(editor, 2)
        expect(
          editor.action(callCommand(insertMdxJsxCommand.key, { name: 'Kbd' }))
        ).toBe(false)
        expect(markdownOf(editor)).toBe('```\nab\n```\n')
      },
      options
    )
  })

  it('inserts a component that is not in the config with blocks', async () => {
    await withEditor(
      '',
      (editor) => {
        editor.action(callCommand(insertMdxJsxCommand.key, { name: 'Other' }))
        expect(viewOf(editor).state.doc.toString()).toBe(
          'doc(mdx_jsx_flow(paragraph))'
        )
      },
      options
    )
  })

  it('does nothing with no payload', async () => {
    await withEditor('', (editor) => {
      expect(editor.action(callCommand(insertMdxJsxCommand.key))).toBe(false)
    })
  })
})

describe('updateMdxJsxAttributesCommand', () => {
  it('changes the element around the selection', async () => {
    await withEditor(
      '<Callout type="info" open>\n  text\n</Callout>\n',
      (editor) => {
        select(editor, 3)
        expect(
          editor.action(
            callCommand(updateMdxJsxAttributesCommand.key, {
              props: {
                type: 'warning',
                open: null,
                count: { expression: '3' },
              },
            })
          )
        ).toBe(true)
        expect(markdownOf(editor)).toBe(
          '<Callout type="warning" count={3}>\n  text\n</Callout>\n'
        )
      }
    )
  })

  it('changes the element that is selected', async () => {
    await withEditor('a <Icon name="x" /> b\n', (editor) => {
      const view = viewOf(editor)
      view.dispatch(
        view.state.tr.setSelection(NodeSelection.create(view.state.doc, 3))
      )
      editor.action(
        callCommand(updateMdxJsxAttributesCommand.key, {
          attributes: [{ type: 'mdxJsxExpressionAttribute', value: '...rest' }],
        })
      )
      expect(markdownOf(editor)).toBe('a <Icon {...rest} /> b\n')
    })
  })

  it('keeps an element with no content selected', async () => {
    await withEditor('a\n\n<Chart />\n\nb <Icon /> c\n', (editor) => {
      const view = viewOf(editor)
      for (const pos of [3, 8]) {
        view.dispatch(
          view.state.tr.setSelection(NodeSelection.create(view.state.doc, pos))
        )
        editor.action(
          callCommand(updateMdxJsxAttributesCommand.key, {
            props: { src: 'a' },
          })
        )
        const { selection } = view.state
        expect(selection).toBeInstanceOf(NodeSelection)
        expect(selection.from).toBe(pos)
      }
      expect(markdownOf(editor)).toBe(
        'a\n\n<Chart src="a" />\n\nb <Icon src="a" /> c\n'
      )
    })
  })

  it('leaves the selection that is not on the element', async () => {
    await withEditor('a\n\n<Chart />\n', (editor) => {
      const view = viewOf(editor)
      select(editor, 1)
      editor.action(
        callCommand(updateMdxJsxAttributesCommand.key, {
          pos: 3,
          props: { src: 'a' },
        })
      )
      expect(view.state.selection).toBeInstanceOf(TextSelection)
      expect(view.state.selection.from).toBe(1)
    })
  })

  it('changes the element at a position', async () => {
    await withEditor('a\n\n<Chart />\n', (editor) => {
      expect(
        editor.action(
          callCommand(updateMdxJsxAttributesCommand.key, {
            pos: 3,
            props: { src: 'a' },
          })
        )
      ).toBe(true)
      expect(markdownOf(editor)).toBe('a\n\n<Chart src="a" />\n')
    })
  })

  it('does nothing where there is no element', async () => {
    await withEditor('a\n\n<Chart />\n', (editor) => {
      const run = (payload: { pos?: number }) =>
        editor.action(
          callCommand(updateMdxJsxAttributesCommand.key, {
            ...payload,
            props: { src: 'a' },
          })
        )
      expect(run({})).toBe(false)
      expect(run({ pos: 0 })).toBe(false)
      expect(run({ pos: 99 })).toBe(false)
    })
  })
})
