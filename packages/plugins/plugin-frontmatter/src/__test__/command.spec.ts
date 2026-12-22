import type { CmdKey } from '@milkdown/core'
import type { Ctx } from '@milkdown/ctx'
import type { Transaction } from '@milkdown/prose/state'

import {
  commandsCtx,
  Editor,
  defaultValueCtx,
  editorViewOptionsCtx,
  preserveSourceCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { history, undo } from '@milkdown/prose/history'
import { TextSelection } from '@milkdown/prose/state'
import { ReplaceStep } from '@milkdown/prose/transform'
import { $prose, callCommand } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import type { FrontmatterOptions } from '..'

import {
  frontmatter,
  getFrontmatter,
  insertFrontmatterCommand,
  remarkFrontmatterPlugin,
  removeFrontmatterCommand,
  setFrontmatterCommand,
} from '..'
import { docOf, load, markdownOf, viewOf, withEditor } from './test-utils'

const historyPlugin = $prose(() => history())

const withOptions = (
  options?: FrontmatterOptions,
  config?: (ctx: Ctx) => void
) => ({
  plugins: [commonmark, frontmatter, historyPlugin],
  config: (ctx: Ctx) => {
    if (options) ctx.set(remarkFrontmatterPlugin.options.key, options)
    config?.(ctx)
  },
})

const select = (editor: Editor, from: number, to = from) => {
  const view = viewOf(editor)
  view.dispatch(
    view.state.tr.setSelection(TextSelection.create(view.state.doc, from, to))
  )
}

// Undo once. The doc and the markdown must be the ones before, and
// there must be nothing more to undo. The command is the only change
// in the history, so this shows that it is one transaction.
function expectOneUndoStep(
  editor: Editor,
  before: { doc: string; markdown: string }
) {
  const view = viewOf(editor)
  expect(undo(view.state, view.dispatch)).toBe(true)
  expect(docOf(editor)).toBe(before.doc)
  expect(markdownOf(editor)).toBe(before.markdown)
  expect(undo(view.state, view.dispatch)).toBe(false)
}

const snapshot = (editor: Editor) => ({
  doc: docOf(editor),
  markdown: markdownOf(editor),
})

// Run a command and give back the transaction that it dispatches. The
// transaction is then applied to the view.
function run<T>(editor: Editor, key: CmdKey<T>, payload?: T) {
  const view = viewOf(editor)
  const command = editor.ctx.get(commandsCtx).get(key)(payload)
  let tr: Transaction | undefined
  const result = command(view.state, (t) => (tr = t), view)
  if (tr) view.dispatch(tr)
  return { result, tr }
}

describe('setFrontmatterCommand', () => {
  it('adds a frontmatter when there is none', async () => {
    await withEditor(
      'body\n',
      (editor) => {
        const before = snapshot(editor)
        expect(
          editor.action(
            callCommand(setFrontmatterCommand.key, { value: 'title: a' })
          )
        ).toBe(true)
        expect(docOf(editor)).toBe(
          'doc(frontmatter("title: a"), paragraph("body"))'
        )
        expect(markdownOf(editor)).toBe('---\ntitle: a\n---\n\nbody\n')
        expectOneUndoStep(editor, before)
      },
      withOptions()
    )
  })

  it('adds an empty frontmatter', async () => {
    await withEditor(
      'body\n',
      (editor) => {
        expect(
          editor.action(callCommand(setFrontmatterCommand.key, { value: '' }))
        ).toBe(true)
        expect(docOf(editor)).toBe('doc(frontmatter, paragraph("body"))')
        expect(markdownOf(editor)).toBe('---\n---\n\nbody\n')
      },
      withOptions()
    )
  })

  it('changes the text of a frontmatter', async () => {
    await withEditor(
      '---\na: 1\n---\n\nbody\n',
      (editor) => {
        const before = snapshot(editor)
        expect(
          editor.action(
            callCommand(setFrontmatterCommand.key, { value: 'a: 2\nb: 3' })
          )
        ).toBe(true)
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a: 2\\nb: 3"), paragraph("body"))'
        )
        expect(markdownOf(editor)).toBe('---\na: 2\nb: 3\n---\n\nbody\n')
        expectOneUndoStep(editor, before)
      },
      withOptions()
    )
  })

  it('empties a frontmatter and keeps the node', async () => {
    await withEditor(
      '---\na: 1\n---\n\nbody\n',
      (editor) => {
        const before = snapshot(editor)
        expect(
          editor.action(callCommand(setFrontmatterCommand.key, { value: '' }))
        ).toBe(true)
        expect(docOf(editor)).toBe('doc(frontmatter, paragraph("body"))')
        expect(markdownOf(editor)).toBe('---\n---\n\nbody\n')
        expectOneUndoStep(editor, before)
      },
      withOptions()
    )
  })

  it('keeps the format when the payload has none', async () => {
    await withEditor(
      '+++\na = 1\n+++\n\nbody\n',
      (editor) => {
        expect(
          editor.action(
            callCommand(setFrontmatterCommand.key, { value: 'a = 2' })
          )
        ).toBe(true)
        expect(editor.action(getFrontmatter())).toEqual({
          format: 'toml',
          value: 'a = 2',
        })
        expect(markdownOf(editor)).toBe('+++\na = 2\n+++\n\nbody\n')
      },
      withOptions(['yaml', 'toml'])
    )
  })

  it('changes the format in one transaction', async () => {
    await withEditor(
      '---\na: 1\n---\n\nbody\n',
      (editor) => {
        const before = snapshot(editor)
        expect(
          editor.action(
            callCommand(setFrontmatterCommand.key, {
              value: 'a = 1',
              format: 'toml',
            })
          )
        ).toBe(true)
        expect(docOf(editor)).toBe(
          'doc(frontmatter("a = 1"), paragraph("body"))'
        )
        expect(markdownOf(editor)).toBe('+++\na = 1\n+++\n\nbody\n')
        expectOneUndoStep(editor, before)
      },
      withOptions(['yaml', 'toml'])
    )
  })

  it('gives a new frontmatter the first type of the options', async () => {
    await withEditor(
      'body\n',
      (editor) => {
        editor.action(
          callCommand(setFrontmatterCommand.key, { value: 'a = 1' })
        )
        expect(markdownOf(editor)).toBe('+++\na = 1\n+++\n\nbody\n')
      },
      withOptions(['toml', 'yaml'])
    )
  })

  it('changes only the part of the text that is different', async () => {
    const value = 'title: Hello\ntags: [a]'
    await withEditor(
      `---\n${value}\n---\n\nbody\n`,
      (editor) => {
        const { result, tr } = run(editor, setFrontmatterCommand.key, {
          value: 'title: Hello\ntags: [a, b]',
        })
        expect(result).toBe(true)
        expect(tr!.steps).toHaveLength(1)
        const step = tr!.steps[0] as ReplaceStep
        expect(step).toBeInstanceOf(ReplaceStep)
        // `, b` goes before the `]`, at 1 + 21.
        expect([step.from, step.to]).toEqual([22, 22])
        expect(step.slice.content.textBetween(0, step.slice.size)).toBe(', b')

        // A position in the common start keeps its place.
        expect(tr!.mapping.map(5)).toBe(5)
        expect(tr!.mapping.map(21)).toBe(21)
        // A position in the common end and in the body moves by the
        // length of the new text.
        expect(tr!.mapping.map(23)).toBe(26)
        expect(tr!.mapping.map(value.length + 3)).toBe(value.length + 6)
        expect(markdownOf(editor)).toBe(
          '---\ntitle: Hello\ntags: [a, b]\n---\n\nbody\n'
        )
      },
      withOptions()
    )
  })

  it('deletes only the part of the text that is not in the new text', async () => {
    await withEditor(
      '---\naaa: 1\n---\n',
      (editor) => {
        const { tr } = run(editor, setFrontmatterCommand.key, {
          value: 'aa: 1',
        })
        expect(tr!.steps).toHaveLength(1)
        const step = tr!.steps[0] as ReplaceStep
        expect(step.to - step.from).toBe(1)
        expect(step.slice.size).toBe(0)
        expect(tr!.mapping.map(1)).toBe(1)
        expect(markdownOf(editor)).toBe('---\naa: 1\n---\n')
      },
      withOptions()
    )
  })

  it('keeps the positions in the text when only the format changes', async () => {
    await withEditor(
      '---\na = 1\n---\n',
      (editor) => {
        const { tr } = run(editor, setFrontmatterCommand.key, {
          value: 'a = 1',
          format: 'toml',
        })
        expect(tr!.steps).toHaveLength(1)
        expect(tr!.mapping.map(3)).toBe(3)
        expect(markdownOf(editor)).toBe('+++\na = 1\n+++\n')
      },
      withOptions(['yaml', 'toml'])
    )
  })

  it('changes the format and the text in one transaction', async () => {
    await withEditor(
      '---\na = 1\n---\n\nbody\n',
      (editor) => {
        const before = snapshot(editor)
        const { result, tr } = run(editor, setFrontmatterCommand.key, {
          value: 'a = 12',
          format: 'toml',
        })
        expect(result).toBe(true)
        // One step for the format and one step for the text.
        expect(tr!.steps).toHaveLength(2)
        const step = tr!.steps[1] as ReplaceStep
        expect([step.from, step.to]).toEqual([6, 6])
        // A position in the text before the change keeps its place. A
        // position in the body moves by the length of the new text.
        expect(tr!.mapping.map(3)).toBe(3)
        expect(tr!.mapping.map(6, -1)).toBe(6)
        expect(tr!.mapping.map(8)).toBe(9)
        expect(markdownOf(editor)).toBe('+++\na = 12\n+++\n\nbody\n')
        expectOneUndoStep(editor, before)
      },
      withOptions(['yaml', 'toml'])
    )
  })

  it('maps a selection in the frontmatter', async () => {
    await withEditor(
      '---\ntitle: Hello\n---\n\nbody\n',
      (editor) => {
        // Select `Hel`, then the text before it changes.
        select(editor, 8, 11)
        editor.action(
          callCommand(setFrontmatterCommand.key, { value: 'name: Hello' })
        )
        const { selection, doc } = viewOf(editor).state
        // `title` becomes `name`: the common start is empty and the
        // common end is `e: Hello`. So `ti` goes and `na` comes, and
        // `Hel` moves back by one.
        expect([selection.from, selection.to]).toEqual([7, 10])
        expect(doc.textBetween(selection.from, selection.to)).toBe('Hel')
      },
      withOptions()
    )
  })

  it('takes a value that is in the document already', async () => {
    // The file has a CR at the end of the value. The command does not
    // take such a value from the outside, because it does not come back
    // the same. The value of the document itself is the same as before.
    await withEditor(
      '---\na\r\r\n---\n\nbody\n',
      (editor) => {
        const matter = editor.action(getFrontmatter())
        expect(matter).toEqual({ format: 'yaml', value: 'a\r' })
        const view = viewOf(editor)
        const state = view.state
        const { result, tr } = run(editor, setFrontmatterCommand.key, matter!)
        expect(result).toBe(true)
        expect(tr).toBeUndefined()
        expect(view.state).toBe(state)
      },
      withOptions()
    )
  })

  it.each([
    ['in the common start', 'x\u{1F600}y', 'x\u{1F601}y'],
    ['in the common end', '\u{1F600}y', '\u{1F680}y'],
    ['on both sides', 'a\u{1F600}\u{1F600}b', 'a\u{1F600}c\u{1F600}b'],
    ['in a new emoji', 'a\u{1F600}', 'a\u{1F600}\u{1F600}'],
  ])('does not cut a surrogate pair %s', async (_, prev, next) => {
    await withEditor(
      `---\n${prev}\n---\n`,
      (editor) => {
        const { tr } = run(editor, setFrontmatterCommand.key, {
          value: next,
        })
        const lone =
          /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/
        for (const step of tr!.steps as ReplaceStep[]) {
          const text = step.slice.content.textBetween(0, step.slice.size)
          expect(lone.test(text)).toBe(false)
          // The range that the step replaces has no lone half either.
          const old = tr!.docs[0]!.textBetween(step.from, step.to)
          expect(lone.test(old)).toBe(false)
        }
        expect(editor.action(getFrontmatter())!.value).toBe(next)
      },
      withOptions()
    )
  })

  it('dispatches nothing for the same text and format', async () => {
    await withEditor(
      '---\na: 1\n---\n\nbody\n',
      (editor) => {
        const view = viewOf(editor)
        const state = view.state
        const { result, tr } = run(editor, setFrontmatterCommand.key, {
          value: 'a: 1',
        })
        expect(result).toBe(true)
        expect(tr).toBeUndefined()
        expect(
          editor.action(
            callCommand(setFrontmatterCommand.key, {
              value: 'a: 1',
              format: 'yaml',
            })
          )
        ).toBe(true)
        expect(view.state).toBe(state)
        expect(undo(view.state, view.dispatch)).toBe(false)
      },
      withOptions()
    )
  })

  it.each([
    ['with a frontmatter', '---\na: 1\n---\n\nhello world\n'],
    ['with no frontmatter', 'hello world\n'],
  ])('keeps the selection in the body, %s', async (_, markdown) => {
    await withEditor(
      markdown,
      (editor) => {
        const view = viewOf(editor)
        const start = view.state.doc.lastChild!
        const offset = view.state.doc.content.size - start.nodeSize
        // Select `wor`.
        select(editor, offset + 7, offset + 10)
        editor.action(
          callCommand(setFrontmatterCommand.key, { value: 'a: 1\nb: 2' })
        )
        const { selection, doc } = view.state
        expect(selection).toBeInstanceOf(TextSelection)
        expect(doc.textBetween(selection.from, selection.to)).toBe('wor')
        expect(selection.from).toBe(doc.firstChild!.nodeSize + 7)
      },
      withOptions()
    )
  })

  it('does nothing for a format that is not in the options', async () => {
    await withEditor(
      '---\na: 1\n---\n\nbody\n',
      (editor) => {
        const view = viewOf(editor)
        const state = view.state
        for (const format of ['toml', 'json', 'code']) {
          expect(
            editor.action(
              callCommand(setFrontmatterCommand.key, { value: 'a', format })
            )
          ).toBe(false)
        }
        expect(view.state).toBe(state)
      },
      withOptions()
    )
    await withEditor(
      'body\n',
      (editor) => {
        expect(
          editor.action(
            callCommand(setFrontmatterCommand.key, {
              value: 'a = 1',
              format: 'toml',
            })
          )
        ).toBe(false)
        expect(markdownOf(editor)).toBe('body\n')
      },
      withOptions()
    )
  })

  it('does nothing for a payload with no value', async () => {
    await withEditor(
      'body\n',
      (editor) => {
        expect(editor.action(callCommand(setFrontmatterCommand.key))).toBe(
          false
        )
        expect(markdownOf(editor)).toBe('body\n')
      },
      withOptions()
    )
  })

  it('writes TOML when the options give it', async () => {
    await withEditor(
      'body\n',
      (editor) => {
        expect(
          editor.action(
            callCommand(setFrontmatterCommand.key, {
              value: 'a = 1\n---',
              format: 'toml',
            })
          )
        ).toBe(true)
        expect(markdownOf(editor)).toBe('+++\na = 1\n---\n+++\n\nbody\n')
        // The closing fence of TOML is not allowed in its text.
        expect(
          editor.action(
            callCommand(setFrontmatterCommand.key, { value: 'a = 1\n+++' })
          )
        ).toBe(false)
      },
      withOptions(['yaml', 'toml'])
    )
  })

  it('runs in an editor that is not editable', async () => {
    await withEditor(
      'body\n',
      (editor) => {
        expect(viewOf(editor).editable).toBe(false)
        expect(
          editor.action(callCommand(setFrontmatterCommand.key, { value: 'a' }))
        ).toBe(true)
        expect(markdownOf(editor)).toBe('---\na\n---\n\nbody\n')
      },
      withOptions(undefined, (ctx) =>
        ctx.set(editorViewOptionsCtx, { editable: () => false })
      )
    )
  })
})

// A value that the command takes comes back the same after the document
// is written and read again. A value that it does not take does not
// come back.
describe('setFrontmatterCommand with a text that cannot round trip', () => {
  const custom = { type: 'custom', fence: { open: '<<<', close: '>>>' } }
  const fences: Record<string, [string, string]> = {
    yaml: ['---', '---'],
    toml: ['+++', '+++'],
    custom: ['<<<', '>>>'],
  }

  it.each<[string, FrontmatterOptions, string, string, boolean]>([
    ['a plain text', ['yaml'], 'yaml', 'a: 1\nb: 2', true],
    ['a closing fence', ['yaml'], 'yaml', 'a: 1\n---\nb: 2', false],
    ['only a closing fence', ['yaml'], 'yaml', '---', false],
    ['a fence at the start', ['yaml'], 'yaml', '---\na: 1', false],
    ['a fence at the end', ['yaml'], 'yaml', 'a: 1\n---', false],
    ['a fence with spaces', ['yaml'], 'yaml', 'a\n---   ', false],
    ['a fence with a tab', ['yaml'], 'yaml', 'a\n---\t', false],
    ['a fence after CR', ['yaml'], 'yaml', 'a\r---\rb', false],
    ['a fence after CRLF', ['yaml'], 'yaml', 'a\r\n---\r\nb', false],
    ['four dashes', ['yaml'], 'yaml', 'a\n----\nb', true],
    ['an indented fence', ['yaml'], 'yaml', 'a\n ---\nb', true],
    ['a tab before a fence', ['yaml'], 'yaml', 'a\n\t---\nb', true],
    ['a fence with text after', ['yaml'], 'yaml', 'a\n--- b\nc', true],
    ['the TOML fence in YAML', ['yaml', 'toml'], 'yaml', 'a\n+++\nb', true],
    ['the YAML fence in TOML', ['yaml', 'toml'], 'toml', 'a\n---\nb', true],
    ['the TOML fence in TOML', ['yaml', 'toml'], 'toml', 'a\n+++   ', false],
    ['blank lines', ['yaml'], 'yaml', '\n\na\n\n', true],
    ['a CR at the start', ['yaml'], 'yaml', '\ra', true],
    ['a CRLF at the end', ['yaml'], 'yaml', 'a\r\n', true],
    ['a CR at the end', ['yaml'], 'yaml', 'a\r', false],
    ['only a CR', ['yaml'], 'yaml', '\r', false],
    ['a U+0000', ['yaml'], 'yaml', 'a\u0000b', false],
    [
      'the closing fence of a custom matter',
      [custom],
      'custom',
      'a\n>>>  \nb',
      false,
    ],
    [
      'the opening fence of a custom matter',
      [custom],
      'custom',
      'a\n<<<\nb',
      true,
    ],
    [
      'the YAML fence in a custom matter',
      ['yaml', custom],
      'custom',
      'a\n---\nb',
      true,
    ],
    ['the custom fence in YAML', ['yaml', custom], 'yaml', 'a\n>>>\nb', true],
  ])('%s', async (_, options, format, value, accepted) => {
    const result = await withEditor(
      'body\n',
      (editor) => {
        const done = editor.action(
          callCommand(setFrontmatterCommand.key, { value, format })
        )
        return { done, markdown: markdownOf(editor) }
      },
      withOptions(options)
    )
    expect(result.done).toBe(accepted)

    // Write the frontmatter the way the serializer does, and read it.
    const [open, close] = fences[format]!
    const markdown = `${open}\n${value}\n${close}\n\nbody\n`
    if (accepted) expect(result.markdown).toBe(markdown)
    else expect(result.markdown).toBe('body\n')

    const read = await withEditor(
      markdown,
      (editor) => editor.action(getFrontmatter()),
      withOptions(options)
    )
    if (accepted) expect(read).toEqual({ format, value })
    else expect(read).not.toEqual({ format, value })
  })
})

// The serializer writes the last matter of a type. The parser takes the
// first matter that has the opening fence. The commands take a format
// only when the two agree.
describe('commands with options that do not give back the format', () => {
  const semicolons = { type: 'custom', fence: ';;;' }
  const percents = { type: 'custom', fence: '%%%' }
  const withTab = { type: 'custom', fence: { open: '>>\t', close: '<<' } }
  const dots = { type: 'other', fence: { open: '---', close: '...' } }
  const open = (fence: string) => ({
    type: 'custom',
    fence: { open: fence, close: ';;;' },
  })

  it.each<[string, FrontmatterOptions, string, string, boolean]>([
    [
      'the fence of the last matter of the type',
      [semicolons, percents],
      'custom',
      'a\n%%%\nb',
      false,
    ],
    [
      'the fence of the first matter of the type',
      [semicolons, percents],
      'custom',
      'a\n;;;\nb',
      true,
    ],
    ['a fence with a tab', [withTab], 'custom', '', false],
    ['a fence with a U+0000', [open('a\u0000b')], 'custom', 'a', false],
    ['an opening fence after a space', [open(' ;;;')], 'custom', 'a', false],
    ['an opening fence after a BOM', [open('\uFEFF;;;')], 'custom', 'a', false],
    ['a BOM in an opening fence', [open(';\uFEFF;')], 'custom', 'a', true],
    [
      'a later matter with the fence of YAML and a space',
      ['yaml', open('--- ')],
      'custom',
      'a\n---\nb',
      false,
    ],
    [
      'a later matter with the fence of YAML',
      ['yaml', dots],
      'other',
      'a',
      false,
    ],
    ['YAML before a matter with its fence', ['yaml', dots], 'yaml', 'a', true],
    ['the same matter two times', ['yaml', 'yaml'], 'yaml', 'a', true],
  ])('%s', async (_, options, format, value, accepted) => {
    const result = await withEditor(
      'body\n',
      (editor) => {
        const done = editor.action(
          callCommand(setFrontmatterCommand.key, { value, format })
        )
        return { done, markdown: markdownOf(editor) }
      },
      withOptions(options)
    )
    expect(result.done).toBe(accepted)
    if (!accepted) {
      expect(result.markdown).toBe('body\n')
      return
    }

    const read = await withEditor(
      result.markdown,
      (editor) => editor.action(getFrontmatter()),
      withOptions(options)
    )
    expect(read).toEqual({ format, value })
  })

  it('insertFrontmatterCommand does not take such a format', async () => {
    const result = await withEditor(
      'body\n',
      (editor) => ({
        tab: editor.action(
          callCommand(insertFrontmatterCommand.key, { format: 'custom' })
        ),
        later: editor.action(
          callCommand(insertFrontmatterCommand.key, { format: 'other' })
        ),
        doc: docOf(editor),
      }),
      withOptions([withTab, 'yaml', dots])
    )
    expect(result).toEqual({
      tab: false,
      later: false,
      doc: 'doc(paragraph("body"))',
    })
  })
})

describe('setFrontmatterCommand with source preservation', () => {
  const body = '- one\n- two\n\n\n\nSome   *text*  here\n\n'
  const options = withOptions(undefined, (ctx) =>
    ctx.set(preserveSourceCtx, true)
  )

  it('keeps the body when the frontmatter changes', async () => {
    const result = await withEditor(
      `---  \n# note\na:   1\n---\n\n\n${body}`,
      (editor) => {
        editor.action(
          callCommand(setFrontmatterCommand.key, { value: '# note\na:   2' })
        )
        return markdownOf(editor)
      },
      options
    )
    expect(result).toBe(`---\n# note\na:   2\n---\n\n${body}`)
  })

  it('keeps the body when a frontmatter is added', async () => {
    const result = await withEditor(
      body,
      (editor) => {
        editor.action(callCommand(setFrontmatterCommand.key, { value: 'a: 1' }))
        return markdownOf(editor)
      },
      options
    )
    expect(result).toBe(`---\na: 1\n---\n\n${body}`)
  })
})

describe('removeFrontmatterCommand', () => {
  it('removes the frontmatter', async () => {
    await withEditor(
      '---\na: 1\n---\n\nbody\n',
      (editor) => {
        const before = snapshot(editor)
        expect(editor.action(callCommand(removeFrontmatterCommand.key))).toBe(
          true
        )
        expect(docOf(editor)).toBe('doc(paragraph("body"))')
        expect(markdownOf(editor)).toBe('body\n')
        expect(editor.action(getFrontmatter())).toBeNull()
        expectOneUndoStep(editor, before)
      },
      withOptions()
    )
  })

  it('removes an empty frontmatter', async () => {
    await withEditor(
      '---\n---\n\nbody\n',
      (editor) => {
        expect(editor.action(callCommand(removeFrontmatterCommand.key))).toBe(
          true
        )
        expect(markdownOf(editor)).toBe('body\n')
      },
      withOptions()
    )
  })

  it('returns false when there is no frontmatter', async () => {
    await withEditor(
      'body\n',
      (editor) => {
        const view = viewOf(editor)
        const state = view.state
        expect(editor.action(callCommand(removeFrontmatterCommand.key))).toBe(
          false
        )
        expect(view.state).toBe(state)
        expect(markdownOf(editor)).toBe('body\n')
      },
      withOptions()
    )
  })

  it('moves a selection in the frontmatter to the body', async () => {
    await withEditor(
      '---\na: 1\n---\n\nbody\n',
      (editor) => {
        select(editor, 2)
        editor.action(callCommand(removeFrontmatterCommand.key))
        const { selection } = viewOf(editor).state
        expect(selection.from).toBe(1)
        expect(selection.$from.parent.type.name).toBe('paragraph')
      },
      withOptions()
    )
  })

  it('keeps the selection in the body', async () => {
    await withEditor(
      '---\na: 1\n---\n\nbody\n',
      (editor) => {
        select(editor, 8, 10)
        editor.action(callCommand(removeFrontmatterCommand.key))
        const { selection, doc } = viewOf(editor).state
        expect(doc.textBetween(selection.from, selection.to)).toBe('od')
      },
      withOptions()
    )
  })

  it('runs in an editor that is not editable', async () => {
    await withEditor(
      '---\na: 1\n---\n\nbody\n',
      (editor) => {
        expect(editor.action(callCommand(removeFrontmatterCommand.key))).toBe(
          true
        )
        expect(markdownOf(editor)).toBe('body\n')
      },
      withOptions(undefined, (ctx) =>
        ctx.set(editorViewOptionsCtx, { editable: () => false })
      )
    )
  })
})

describe('insertFrontmatterCommand', () => {
  it('adds an empty frontmatter and puts the cursor in it', async () => {
    await withEditor(
      'body\n',
      (editor) => {
        select(editor, 3)
        const before = snapshot(editor)
        const { result, tr } = run(editor, insertFrontmatterCommand.key)
        expect(result).toBe(true)
        expect(tr!.scrolledIntoView).toBe(true)
        expect(docOf(editor)).toBe('doc(frontmatter, paragraph("body"))')
        expect(markdownOf(editor)).toBe('---\n---\n\nbody\n')

        const { selection } = viewOf(editor).state
        expect(selection.empty).toBe(true)
        expect(selection.from).toBe(1)
        expect(selection.$from.parent.type.name).toBe('frontmatter')
        expectOneUndoStep(editor, before)
      },
      withOptions()
    )
  })

  it('adds a frontmatter to an empty document', async () => {
    await withEditor(
      '',
      (editor) => {
        expect(editor.action(callCommand(insertFrontmatterCommand.key))).toBe(
          true
        )
        expect(docOf(editor)).toBe('doc(frontmatter, paragraph)')
        expect(markdownOf(editor)).toBe('---\n---\n')

        // The cursor is in the frontmatter, so typed text goes there.
        const view = viewOf(editor)
        view.dispatch(view.state.tr.insertText('a: 1'))
        expect(markdownOf(editor)).toBe('---\na: 1\n---\n')
      },
      withOptions()
    )
  })

  it('adds a frontmatter of the format of the payload', async () => {
    await withEditor(
      'body\n',
      (editor) => {
        expect(
          editor.action(
            callCommand(insertFrontmatterCommand.key, { format: 'toml' })
          )
        ).toBe(true)
        expect(markdownOf(editor)).toBe('+++\n+++\n\nbody\n')
      },
      withOptions(['yaml', 'toml'])
    )
  })

  it('gives a new frontmatter the first type of the options', async () => {
    await withEditor(
      'body\n',
      (editor) => {
        editor.action(callCommand(insertFrontmatterCommand.key))
        expect(markdownOf(editor)).toBe('+++\n+++\n\nbody\n')
      },
      withOptions('toml')
    )
  })

  it('only moves the cursor when there is a frontmatter', async () => {
    await withEditor(
      '---\na: 1\n---\n\nbody\n',
      (editor) => {
        select(editor, 9)
        const view = viewOf(editor)
        const doc = view.state.doc
        const { result, tr } = run(editor, insertFrontmatterCommand.key, {
          format: 'toml',
        })
        expect(result).toBe(true)
        expect(tr!.docChanged).toBe(false)
        expect(tr!.scrolledIntoView).toBe(true)
        expect(view.state.doc).toBe(doc)

        // The end of `a: 1`.
        const { selection } = view.state
        expect(selection.empty).toBe(true)
        expect(selection.from).toBe(5)
        expect(selection.$from.parent.type.name).toBe('frontmatter')
        // The frontmatter keeps its format.
        expect(markdownOf(editor)).toBe('---\na: 1\n---\n\nbody\n')
        expect(undo(view.state, view.dispatch)).toBe(false)
      },
      withOptions(['yaml', 'toml'])
    )
  })

  it('does nothing for a format that is not in the options', async () => {
    for (const markdown of ['body\n', '---\na: 1\n---\n\nbody\n']) {
      await withEditor(
        markdown,
        (editor) => {
          const view = viewOf(editor)
          const state = view.state
          expect(
            editor.action(
              callCommand(insertFrontmatterCommand.key, { format: 'toml' })
            )
          ).toBe(false)
          expect(view.state).toBe(state)
        },
        withOptions()
      )
    }
  })

  it('runs in an editor that is not editable', async () => {
    await withEditor(
      'body\n',
      (editor) => {
        expect(editor.action(callCommand(insertFrontmatterCommand.key))).toBe(
          true
        )
        expect(markdownOf(editor)).toBe('---\n---\n\nbody\n')
      },
      withOptions(undefined, (ctx) =>
        ctx.set(editorViewOptionsCtx, { editable: () => false })
      )
    )
  })
})

describe('commands in two editors on one page', () => {
  async function create(options?: FrontmatterOptions) {
    const editor = Editor.make().config((ctx) => {
      ctx.set(defaultValueCtx, 'body\n')
      if (options) ctx.set(remarkFrontmatterPlugin.options.key, options)
    })
    editor.use(commonmark).use(frontmatter)
    await editor.create()
    return editor
  }

  it('change only the editor that calls them', async () => {
    const yaml = await create()
    const toml = await create('toml')
    try {
      expect(
        yaml.action(callCommand(setFrontmatterCommand.key, { value: 'a: 1' }))
      ).toBe(true)
      expect(markdownOf(yaml)).toBe('---\na: 1\n---\n\nbody\n')
      expect(markdownOf(toml)).toBe('body\n')

      // Each editor reads its own options.
      expect(toml.action(callCommand(insertFrontmatterCommand.key))).toBe(true)
      expect(toml.action(getFrontmatter())).toEqual({
        format: 'toml',
        value: '',
      })
      expect(yaml.action(getFrontmatter())).toEqual({
        format: 'yaml',
        value: 'a: 1',
      })

      expect(toml.action(callCommand(removeFrontmatterCommand.key))).toBe(true)
      expect(markdownOf(toml)).toBe('body\n')
      expect(markdownOf(yaml)).toBe('---\na: 1\n---\n\nbody\n')
    } finally {
      await Promise.all(
        [yaml, toml].map((editor) => editor.destroy().catch(() => {}))
      )
    }
  })
})

describe('getMarkdown after a command', () => {
  it('reads back the same document', async () => {
    const markdown = await withEditor(
      'body\n',
      (editor) => {
        editor.action(
          callCommand(setFrontmatterCommand.key, { value: 'a: 1\n\nb: 2' })
        )
        return markdownOf(editor)
      },
      withOptions()
    )
    expect(await load(markdown)).toEqual({
      doc: 'doc(frontmatter("a: 1\\n\\nb: 2"), paragraph("body"))',
      markdown,
    })
  })
})
