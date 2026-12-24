import type { CmdKey } from '@milkdown/core'
import type { Ctx } from '@milkdown/ctx'
import type { Command } from '@milkdown/prose/state'

import { defaultValueCtx, Editor } from '@milkdown/core'
import { clipboard } from '@milkdown/plugin-clipboard'
import {
  blockquoteSchema,
  codeBlockSchema,
  commonmark,
  createCodeBlockCommand,
  headingSchema,
  paragraphSchema,
  setBlockTypeCommand,
  toggleBlockquoteCommand,
  toggleBulletListCommand,
  toggleOrderedListCommand,
  turnIntoTextCommand,
  wrapInBlockTypeCommand,
  wrapInHeadingCommand,
} from '@milkdown/preset-commonmark'
import { browser } from '@milkdown/prose'
import { lift, setBlockType, wrapIn } from '@milkdown/prose/commands'
import { AllSelection, NodeSelection } from '@milkdown/prose/state'
import { callCommand, replaceAll, setMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import {
  frontmatter,
  frontmatterTypeGuardPlugin,
  insertFrontmatterCommand,
  remarkFrontmatterPlugin,
  removeFrontmatterCommand,
  setFrontmatterCommand,
} from '..'
import {
  docOf,
  historyPlugin,
  markdownOf,
  paste,
  press,
  redoIn,
  select,
  type,
  undoIn,
  viewOf,
  withEditor,
} from './test-utils'

const plugins = [commonmark, frontmatter, historyPlugin, clipboard]
const options = {
  plugins,
  config: (ctx: Ctx) =>
    ctx.set(remarkFrontmatterPlugin.options.key, ['yaml', 'toml']),
}

const source = '---\ntitle: Hello\nb: 2\n---\n\nbody\n'
const original = 'doc(frontmatter("title: Hello\\nb: 2"), paragraph("body"))'
// The frontmatter is 19 long. The body starts at 19.
const BODY = 19

const mod = browser.mac ? { metaKey: true } : { ctrlKey: true }
const shortcut = (key: string) => (editor: Editor) =>
  press(editor, key, { ...mod, altKey: true })

const call =
  <T>(key: CmdKey<T>, payload?: T) =>
  (editor: Editor) =>
    editor.action(callCommand(key, payload))

const prose = (command: (editor: Editor) => Command) => (editor: Editor) => {
  const view = viewOf(editor)
  return command(editor)(view.state, view.dispatch)
}

describe('frontmatterTypeGuardPlugin', () => {
  describe('refuses a change of the type', () => {
    it.each<[string, (editor: Editor) => unknown, unknown]>([
      ['Mod-Alt-1', shortcut('1'), true],
      ['Mod-Alt-6', shortcut('6'), true],
      ['Mod-Alt-0', shortcut('0'), true],
      ['Mod-Alt-c', shortcut('c'), true],
      ['wrapInHeadingCommand', call(wrapInHeadingCommand.key, 2), true],
      ['turnIntoTextCommand', call(turnIntoTextCommand.key), true],
      ['createCodeBlockCommand', call(createCodeBlockCommand.key), true],
      [
        'setBlockTypeCommand',
        (editor) =>
          editor.action(
            callCommand(setBlockTypeCommand.key, {
              nodeType: headingSchema.type(editor.ctx),
              attrs: { level: 1 },
            })
          ),
        true,
      ],
      [
        'setBlockType of a code block',
        prose((editor) => setBlockType(codeBlockSchema.type(editor.ctx))),
        true,
      ],
    ])('%s', async (_name, run, result) => {
      await withEditor(
        source,
        (editor) => {
          select(editor, 3)
          expect(run(editor)).toBe(result)
          expect(docOf(editor)).toBe(original)
          expect(markdownOf(editor)).toBe(source)
          // The refused change is not in the history.
          expect(undoIn(editor)).toBe(false)
        },
        options
      )
    })

    it('setNodeMarkup with another type', async () => {
      await withEditor(
        source,
        (editor) => {
          const view = viewOf(editor)
          const before = view.state
          view.dispatch(
            view.state.tr.setNodeMarkup(0, paragraphSchema.type(editor.ctx))
          )
          expect(view.state).toBe(before)
          expect(docOf(editor)).toBe(original)
        },
        options
      )
    })

    it('a change of the node selection of the frontmatter', async () => {
      await withEditor(
        source,
        (editor) => {
          const view = viewOf(editor)
          view.dispatch(
            view.state.tr.setSelection(NodeSelection.create(view.state.doc, 0))
          )
          expect(shortcut('1')(editor)).toBe(true)
          expect(docOf(editor)).toBe(original)
        },
        options
      )
    })

    it('an empty frontmatter', async () => {
      await withEditor(
        '---\n---\n\nbody\n',
        (editor) => {
          select(editor, 1)
          expect(shortcut('1')(editor)).toBe(true)
          expect(docOf(editor)).toBe('doc(frontmatter, paragraph("body"))')
        },
        options
      )
    })

    it('the whole change, also for the blocks of the body', async () => {
      await withEditor(
        source,
        (editor) => {
          select(editor, 3, BODY + 3)
          expect(shortcut('1')(editor)).toBe(true)
          expect(docOf(editor)).toBe(original)
        },
        options
      )
    })

    it('a selection of all, with the blocks of the body', async () => {
      const markdown = '---\na: 1\n---\n\n# head\n\ntext\n'
      await withEditor(
        markdown,
        (editor) => {
          const view = viewOf(editor)
          const before = docOf(editor)
          view.dispatch(
            view.state.tr.setSelection(new AllSelection(view.state.doc))
          )
          expect(shortcut('0')(editor)).toBe(true)
          expect(docOf(editor)).toBe(before)
          expect(markdownOf(editor)).toBe(markdown)
        },
        options
      )
    })

    it('a change that also edits the text', async () => {
      await withEditor(
        source,
        (editor) => {
          const view = viewOf(editor)
          const tr = view.state.tr.delete(1, 3)
          tr.setBlockType(1, 1, headingSchema.type(editor.ctx), { level: 1 })
          view.dispatch(tr)
          expect(docOf(editor)).toBe(original)
        },
        options
      )
    })
  })

  // Regression tests. These cases pass also without the guard. They
  // show that the guard does not change them.
  describe('regression: the same as without the guard', () => {
    describe('leaves a change that the schema refuses', () => {
      it.each<[string, (editor: Editor) => unknown]>([
        [
          'wrapInBlockTypeCommand',
          (editor) =>
            editor.action(
              callCommand(wrapInBlockTypeCommand.key, {
                nodeType: blockquoteSchema.type(editor.ctx),
              })
            ),
        ],
        ['toggleBlockquoteCommand', call(toggleBlockquoteCommand.key)],
        ['toggleBulletListCommand', call(toggleBulletListCommand.key)],
        ['toggleOrderedListCommand', call(toggleOrderedListCommand.key)],
        [
          'wrapIn',
          prose((editor) => wrapIn(blockquoteSchema.type(editor.ctx))),
        ],
        ['lift', prose(() => lift)],
      ])('%s returns false', async (_name, run) => {
        await withEditor(
          source,
          (editor) => {
            select(editor, 3)
            expect(run(editor)).toBe(false)
            expect(docOf(editor)).toBe(original)
          },
          options
        )
      })
    })

    // The input rules of blocks do not run in a code node. The text stays
    // in the frontmatter.
    it.each([
      ['# ', '# title: Hello'],
      ['> ', '> title: Hello'],
      ['- ', '- title: Hello'],
      ['1. ', '1. title: Hello'],
      ['```', '```title: Hello'],
    ])('keeps the text of the input rule %j', async (text, line) => {
      await withEditor(
        source,
        (editor) => {
          select(editor, 1)
          type(editor, text)
          expect(docOf(editor)).toBe(
            `doc(frontmatter(${JSON.stringify(`${line}\nb: 2`)}), paragraph("body"))`
          )
        },
        options
      )
    })

    it('keeps a typed `---` line as text', async () => {
      await withEditor(
        source,
        (editor) => {
          select(editor, 13)
          type(editor, '\n---')
          expect(docOf(editor)).toBe(
            'doc(frontmatter("title: Hello\\n---\\nb: 2"), paragraph("body"))'
          )
        },
        options
      )
    })

    describe('keeps the changes that are not a change of the type', () => {
      // Each change, the document after it, and its markdown. Undo gives
      // the source back, and redo the change again.
      it.each<[string, (editor: Editor) => unknown, string]>([
        [
          'setFrontmatterCommand',
          (editor) =>
            editor.action(
              callCommand(setFrontmatterCommand.key, { value: 'title: Bye' })
            ),
          'doc(frontmatter("title: Bye"), paragraph("body"))',
        ],
        [
          'setFrontmatterCommand with a new format',
          (editor) =>
            editor.action(
              callCommand(setFrontmatterCommand.key, {
                value: 'title = 1',
                format: 'toml',
              })
            ),
          'doc(frontmatter("title = 1"), paragraph("body"))',
        ],
        [
          'removeFrontmatterCommand',
          (editor) => editor.action(callCommand(removeFrontmatterCommand.key)),
          'doc(paragraph("body"))',
        ],
        [
          'Backspace after select-all',
          (editor) => {
            const view = viewOf(editor)
            view.dispatch(
              view.state.tr.setSelection(new AllSelection(view.state.doc))
            )
            press(editor, 'Backspace')
          },
          'doc(paragraph)',
        ],
        [
          'Backspace on the node selection',
          (editor) => {
            const view = viewOf(editor)
            view.dispatch(
              view.state.tr.setSelection(
                NodeSelection.create(view.state.doc, 0)
              )
            )
            press(editor, 'Backspace')
          },
          'doc(paragraph("body"))',
        ],
        [
          'setMarkdown with a heading',
          (editor) => editor.action(setMarkdown('# title: Hello\n\nbody\n')),
          'doc(heading("title: Hello"), paragraph("body"))',
        ],
        [
          'a delete across the end of the frontmatter',
          (editor) => {
            select(editor, 3, BODY + 3)
            press(editor, 'Backspace')
          },
          'doc(frontmatter("ti"), paragraph("dy"))',
        ],
        [
          'a paste of a frontmatter in the body',
          (editor) => {
            select(editor, BODY + 5)
            paste(editor, { 'text/plain': '---\na: 1\n---\n\nnext' })
          },
          'doc(frontmatter("title: Hello\\nb: 2"), paragraph("body"), code_block("a: 1"), paragraph("next"))',
        ],
        [
          'a replace of the whole document',
          (editor) => {
            const view = viewOf(editor)
            const { schema } = view.state
            const tr = view.state.tr.replaceWith(
              0,
              view.state.doc.content.size,
              schema.nodes.heading!.create(
                { level: 1 },
                schema.text('title: Hello')
              )
            )
            view.dispatch(tr)
          },
          'doc(heading("title: Hello"))',
        ],
      ])('%s', async (_name, run, changed) => {
        await withEditor(
          source,
          (editor) => {
            run(editor)
            expect(docOf(editor)).toBe(changed)
            expect(undoIn(editor)).toBe(true)
            expect(docOf(editor)).toBe(original)
            expect(markdownOf(editor)).toBe(source)
            expect(redoIn(editor)).toBe(true)
            expect(docOf(editor)).toBe(changed)
          },
          options
        )
      })

      it('keeps the new format of setFrontmatterCommand', async () => {
        const toml = '+++\ntitle = 1\n+++\n\nbody\n'
        await withEditor(
          source,
          (editor) => {
            editor.action(
              callCommand(setFrontmatterCommand.key, {
                value: 'title = 1',
                format: 'toml',
              })
            )
            expect(markdownOf(editor)).toBe(toml)
            expect(undoIn(editor)).toBe(true)
            expect(markdownOf(editor)).toBe(source)
            expect(redoIn(editor)).toBe(true)
            expect(markdownOf(editor)).toBe(toml)
          },
          options
        )
      })

      it('setMarkdown on a large document', async () => {
        // Above 500 blocks, the diff of `setMarkdown` compares tokens. The
        // change of the frontmatter into a heading is then a replace of the
        // opening token of the node, not a replace of the node.
        const body = Array.from({ length: 520 }, (_, i) => `p${i}`).join('\n\n')
        const markdown = `---\na: 1\n---\n\n${body}\n`
        const next = `# a: 1\n\n${body}\n`
        await withEditor(
          markdown,
          (editor) => {
            editor.action(setMarkdown(next))
            expect(markdownOf(editor)).toBe(next)
            expect(viewOf(editor).state.doc.firstChild?.type.name).toBe(
              'heading'
            )
            expect(undoIn(editor)).toBe(true)
            expect(markdownOf(editor)).toBe(markdown)
            expect(redoIn(editor)).toBe(true)
            expect(markdownOf(editor)).toBe(next)
          },
          options
        )
      })

      it('Backspace in an empty frontmatter', async () => {
        await withEditor(
          '---\n---\n\nbody\n',
          (editor) => {
            select(editor, 1)
            expect(press(editor, 'Backspace')).toBe(true)
            expect(docOf(editor)).toBe('doc(paragraph("body"))')
            expect(undoIn(editor)).toBe(true)
            expect(docOf(editor)).toBe('doc(frontmatter, paragraph("body"))')
            expect(redoIn(editor)).toBe(true)
            expect(docOf(editor)).toBe('doc(paragraph("body"))')
          },
          options
        )
      })

      it('insertFrontmatterCommand', async () => {
        await withEditor(
          'body\n',
          (editor) => {
            editor.action(callCommand(insertFrontmatterCommand.key))
            expect(docOf(editor)).toBe('doc(frontmatter, paragraph("body"))')
            expect(undoIn(editor)).toBe(true)
            expect(docOf(editor)).toBe('doc(paragraph("body"))')
            expect(redoIn(editor)).toBe(true)
            expect(docOf(editor)).toBe('doc(frontmatter, paragraph("body"))')
          },
          options
        )
      })

      it('replaceAll', async () => {
        await withEditor(
          source,
          (editor) => {
            editor.action(replaceAll('# title: Hello\n'))
            expect(docOf(editor)).toBe('doc(heading("title: Hello"))')
            editor.action(replaceAll(source, true))
            expect(docOf(editor)).toBe(original)
            editor.action(replaceAll('title: Hello\n', true))
            expect(docOf(editor)).toBe('doc(paragraph("title: Hello"))')
          },
          options
        )
      })

      it('a change that is not in the history', async () => {
        await withEditor(
          source,
          (editor) => {
            const view = viewOf(editor)
            const tr = view.state.tr.delete(0, BODY)
            view.dispatch(tr.setMeta('addToHistory', false))
            expect(docOf(editor)).toBe('doc(paragraph("body"))')
            expect(undoIn(editor)).toBe(false)
          },
          options
        )
      })

      // A change of the type into a frontmatter is not refused. Its undo
      // changes the type of the frontmatter, and the undo must apply.
      it('an undo that changes the type of the frontmatter', async () => {
        await withEditor(
          'title: Hello\n\nbody\n',
          (editor) => {
            const view = viewOf(editor)
            const type = view.state.schema.nodes.frontmatter!
            view.dispatch(view.state.tr.setNodeMarkup(0, type))
            expect(docOf(editor)).toBe(
              'doc(frontmatter("title: Hello"), paragraph("body"))'
            )
            expect(undoIn(editor)).toBe(true)
            expect(docOf(editor)).toBe(
              'doc(paragraph("title: Hello"), paragraph("body"))'
            )
            expect(redoIn(editor)).toBe(true)
            expect(docOf(editor)).toBe(
              'doc(frontmatter("title: Hello"), paragraph("body"))'
            )
          },
          options
        )
      })
    })
  })

  it('runs only in the editor that uses it', async () => {
    const create = async (use: Parameters<Editor['use']>[0][]) => {
      const editor = Editor.make().config((ctx) =>
        ctx.set(defaultValueCtx, 'title: Hello\n\nbody\n')
      )
      use.forEach((plugin) => editor.use(plugin))
      await editor.create()
      return editor
    }
    const withMatter = await create([commonmark, frontmatter])
    const plain = await create([commonmark])
    try {
      select(plain, 3)
      expect(shortcut('1')(plain)).toBe(true)
      expect(docOf(plain)).toBe(
        'doc(heading("title: Hello"), paragraph("body"))'
      )

      // The guard of the other editor still works.
      const view = viewOf(withMatter)
      const type = view.state.schema.nodes.frontmatter!
      view.dispatch(view.state.tr.setNodeMarkup(0, type))
      select(withMatter, 3)
      expect(shortcut('1')(withMatter)).toBe(true)
      expect(docOf(withMatter)).toBe(
        'doc(frontmatter("title: Hello"), paragraph("body"))'
      )
    } finally {
      await Promise.all(
        [withMatter, plain].map((editor) => editor.destroy().catch(() => {}))
      )
    }
  })

  it('leaves no guard when it is removed', async () => {
    await withEditor(
      source,
      async (editor) => {
        await editor.remove(frontmatterTypeGuardPlugin)
        await editor.create()
        select(editor, 3)
        expect(shortcut('1')(editor)).toBe(true)
        expect(docOf(editor)).toBe(
          'doc(heading("title: Hello", hardbreak, "b: 2"), paragraph("body"))'
        )
      },
      options
    )
  })
})
