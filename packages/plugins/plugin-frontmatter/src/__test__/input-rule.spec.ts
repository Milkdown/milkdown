import type { Editor } from '@milkdown/core'
import type { MilkdownPlugin } from '@milkdown/ctx'

import { inputRulesCtx } from '@milkdown/core'
import {
  commands,
  commonmark,
  inputRules,
  keymap,
  markInputRules,
  plugins,
  schema,
} from '@milkdown/preset-commonmark'
import { closeHistory } from '@milkdown/prose/history'
import { describe, expect, it } from 'vitest'

import { frontmatter, remarkFrontmatterPlugin } from '..'
import {
  docOf,
  historyPlugin,
  markdownOf,
  patternOf,
  press,
  select,
  selectionOf,
  type,
  undoIn,
  viewOf,
  withEditor,
} from './test-utils'

const cursor = (pos: number) => ({ type: 'text', anchor: pos, head: pos })

/// Give the view `text` in one event, as an input method does.
const typeAtOnce = (editor: Editor, text: string) => {
  const view = viewOf(editor)
  const { from, to } = view.state.selection
  const insert = () => view.state.tr.insertText(text, from, to)
  const handled = view.someProp('handleTextInput', (f) =>
    f(view, from, to, text, insert)
  )
  if (!handled) view.dispatch(insert())
}

// The commonmark preset with the frontmatter plugins between its schema
// and its input rules. The rule for a thematic break then comes after
// the rule of this package in the order of use.
const between: MilkdownPlugin[] = [
  schema,
  frontmatter,
  inputRules,
  markInputRules,
  commands,
  keymap,
  plugins,
].flat()

describe.each([
  ['after the commonmark preset', [commonmark, frontmatter, historyPlugin]],
  ['before the input rules of the preset', [between, historyPlugin]],
])('frontmatterInputRule %s', (_name, plugins) => {
  const options = { plugins }

  it('makes a frontmatter from the only paragraph', async () => {
    await withEditor(
      '',
      (editor) => {
        type(editor, '---')
        expect(docOf(editor)).toBe('doc(frontmatter, paragraph)')
        expect(selectionOf(editor)).toEqual(cursor(1))
        expect(markdownOf(editor)).toBe('---\n---\n')

        type(editor, 'a: 1')
        expect(markdownOf(editor)).toBe('---\na: 1\n---\n')
      },
      options
    )
  })

  it('replaces the paragraph when a block follows', async () => {
    await withEditor(
      '<br />\n\nnext\n',
      (editor) => {
        select(editor, 1)
        type(editor, '---')
        expect(docOf(editor)).toBe('doc(frontmatter, paragraph("next"))')
        expect(selectionOf(editor)).toEqual(cursor(1))
        expect(markdownOf(editor)).toBe('---\n---\n\nnext\n')
      },
      options
    )
  })

  it('works when the text comes in one event', async () => {
    await withEditor(
      '',
      (editor) => {
        typeAtOnce(editor, '---')
        expect(docOf(editor)).toBe('doc(frontmatter, paragraph)')
        expect(selectionOf(editor)).toEqual(cursor(1))
      },
      options
    )
  })

  it('gives the typed text back on Backspace', async () => {
    await withEditor(
      '',
      (editor) => {
        type(editor, '---')
        expect(press(editor, 'Backspace')).toBe(true)
        expect(docOf(editor)).toBe('doc(paragraph("---"))')
        expect(selectionOf(editor)).toEqual(cursor(4))
        expect(markdownOf(editor)).toBe('\\---\n')
      },
      options
    )
  })

  it('is one step of the history', async () => {
    await withEditor(
      '',
      (editor) => {
        type(editor, '--')
        const view = viewOf(editor)
        view.dispatch(closeHistory(view.state.tr))
        type(editor, '-')
        expect(undoIn(editor)).toBe(true)
        expect(docOf(editor)).toBe('doc(paragraph("--"))')
        expect(selectionOf(editor)).toEqual(cursor(3))
      },
      options
    )
  })

  it('makes a thematic break in another paragraph', async () => {
    await withEditor(
      'a\n\n<br />\n',
      (editor) => {
        select(editor, 4)
        type(editor, '---')
        expect(docOf(editor)).toBe('doc(paragraph("a"), hr)')
        expect(markdownOf(editor)).toBe('a\n\n***\n')
      },
      options
    )
  })

  it('makes a thematic break when the document has a frontmatter', async () => {
    await withEditor(
      '---\na: 1\n---\n\n<br />\n',
      (editor) => {
        select(editor, 7)
        type(editor, '---')
        expect(docOf(editor)).toBe('doc(frontmatter("a: 1"), hr)')
      },
      options
    )
  })

  it('does nothing when the paragraph has more text', async () => {
    await withEditor(
      'x\n',
      (editor) => {
        select(editor, 1)
        type(editor, '---')
        expect(docOf(editor)).not.toContain('frontmatter')
      },
      options
    )
  })

  it('does nothing in a heading', async () => {
    await withEditor(
      '# <br />\n',
      (editor) => {
        select(editor, 1)
        type(editor, '---')
        expect(docOf(editor)).not.toContain('frontmatter')
      },
      options
    )
  })

  it('is at the head of the input rules', async () => {
    await withEditor(
      '',
      (editor) => {
        const rules = editor.ctx.get(inputRulesCtx)
        expect(patternOf(rules[0]!)).toBe('^(?:---)$')
        expect(
          rules.filter((rule) => patternOf(rule) === '^(?:---)$')
        ).toHaveLength(1)
      },
      options
    )
  })
})

describe('frontmatterInputRule with other matters', () => {
  it('makes a TOML frontmatter from +++', async () => {
    await withEditor(
      '',
      (editor) => {
        type(editor, '+++')
        expect(docOf(editor)).toBe('doc(frontmatter, paragraph)')
        expect(viewOf(editor).state.doc.firstChild?.attrs.format).toBe('toml')
        type(editor, 'a = 1')
        expect(markdownOf(editor)).toBe('+++\na = 1\n+++\n')
      },
      {
        config: (ctx) =>
          ctx.set(remarkFrontmatterPlugin.options.key, ['yaml', 'toml']),
      }
    )
  })

  it('keeps --- a thematic break without YAML', async () => {
    await withEditor(
      '',
      (editor) => {
        type(editor, '---')
        expect(docOf(editor)).toBe('doc(hr)')
      },
      {
        config: (ctx) => ctx.set(remarkFrontmatterPlugin.options.key, 'toml'),
      }
    )
  })

  it('reads the fence of a custom matter', async () => {
    await withEditor(
      '',
      (editor) => {
        type(editor, '===')
        expect(docOf(editor)).toBe('doc(frontmatter, paragraph)')
        expect(viewOf(editor).state.doc.firstChild?.attrs.format).toBe('custom')
      },
      {
        config: (ctx) =>
          ctx.set(remarkFrontmatterPlugin.options.key, [
            { type: 'custom', marker: '=' },
          ]),
      }
    )
  })

  it('skips a fence with a space', async () => {
    await withEditor(
      '',
      (editor) => {
        expect(patternOf(editor.ctx.get(inputRulesCtx)[0]!)).toBe('^(?:---)$')
        type(editor, '<< <')
        expect(docOf(editor)).toBe('doc(paragraph("<< <"))')
      },
      {
        config: (ctx) =>
          ctx.set(remarkFrontmatterPlugin.options.key, [
            { type: 'spaced', fence: { open: '<< <', close: '> >>' } },
            'yaml',
          ]),
      }
    )
  })

  it('adds no rule when no fence is simple', async () => {
    const plain = await withEditor(
      '',
      (editor) => editor.ctx.get(inputRulesCtx).map(patternOf),
      { plugins: [commonmark] }
    )
    await withEditor(
      '',
      (editor) => {
        expect(editor.ctx.get(inputRulesCtx).map(patternOf)).toEqual(plain)
      },
      {
        config: (ctx) =>
          ctx.set(remarkFrontmatterPlugin.options.key, [
            { type: 'spaced', fence: 'a b' },
          ]),
      }
    )
  })
})
