import type { CmdKey, Editor } from '@milkdown/core'

import { commandsCtx, editorViewCtx } from '@milkdown/core'
import {
  NodeSelection,
  Selection,
  SelectionRange,
  TextSelection,
} from '@milkdown/prose/state'
import { getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import {
  getCommonmarkFormat,
  removeLinkCommand,
  setLinkCommand,
  commonmark,
  syncListOrderPlugin,
  toggleBlockquoteCommand,
  toggleBulletListCommand,
  toggleInlineCodeCommand,
  toggleOrderedListCommand,
  toggleStrongCommand,
} from '..'
import { withEditor } from './test-utils'

const viewOf = (editor: Editor) => editor.ctx.get(editorViewCtx)

// Select from the start of the text `from` to the end of the text `to`.
// With one text, select that text. `offset` puts a caret in `from` instead.
function select(editor: Editor, from: string, to = from, offset?: number) {
  const view = viewOf(editor)
  const find = (text: string) => {
    let found = -1
    view.state.doc.descendants((node, pos) => {
      const index = node.isText ? (node.text ?? '').indexOf(text) : -1
      if (found < 0 && index >= 0) found = pos + index
    })
    if (found < 0) throw new Error(`Text not found: ${text}`)
    return found
  }
  const anchor = find(from) + (offset ?? 0)
  const head = offset == null ? find(to) + to.length : anchor
  view.dispatch(
    view.state.tr.setSelection(
      TextSelection.create(view.state.doc, anchor, head)
    )
  )
}

// A selection with one range for each text, as a selection of table
// cells has one range for each cell. The first text is the main range.
class Ranges extends Selection {
  map(): Selection {
    return this
  }
  eq(other: Selection): boolean {
    return other === this
  }
  toJSON() {
    return { type: 'ranges' }
  }
}

function selectRanges(editor: Editor, ...texts: string[]) {
  const view = viewOf(editor)
  const { doc } = view.state
  const ranges = texts.map((text) => {
    let from = -1
    doc.descendants((node, pos) => {
      const index = node.isText ? (node.text ?? '').indexOf(text) : -1
      if (from < 0 && index >= 0) from = pos + index
    })
    if (from < 0) throw new Error(`Text not found: ${text}`)
    return new SelectionRange(
      doc.resolve(from),
      doc.resolve(from + text.length)
    )
  })
  const [main] = ranges
  if (!main) throw new Error('No range')
  view.dispatch(
    view.state.tr.setSelection(new Ranges(main.$from, main.$to, ranges))
  )
}

function call<T>(editor: Editor, key: CmdKey<T>, payload?: T) {
  return editor.ctx.get(commandsCtx).call(key, payload)
}

const markdownOf = (editor: Editor) => editor.action(getMarkdown())
const formatOf = (editor: Editor) => editor.action(getCommonmarkFormat)

describe('getCommonmarkFormat', () => {
  it('should tell the marks of a range', () =>
    withEditor('plain **bold** *em* `code`\n', (editor) => {
      select(editor, 'bold')
      expect(formatOf(editor)).toMatchObject({
        strong: true,
        emphasis: false,
        inlineCode: false,
        link: null,
      })
      select(editor, 'bold', 'code')
      expect(formatOf(editor)).toMatchObject({
        strong: true,
        emphasis: true,
        inlineCode: true,
      })
    }))

  it('should tell the marks at a caret, with the marks that wait', () =>
    withEditor('plain **bold**\n', (editor) => {
      select(editor, 'bold', undefined, 2)
      expect(formatOf(editor).strong).toBe(true)

      select(editor, 'plain', undefined, 2)
      expect(formatOf(editor).strong).toBe(false)
      call(editor, toggleStrongCommand.key)
      expect(formatOf(editor).strong).toBe(true)
    }))

  it('should tell the block', () =>
    withEditor('text\n\n## title\n\n```js\ncode\n```\n\n***\n', (editor) => {
      select(editor, 'text', undefined, 0)
      expect(formatOf(editor)).toMatchObject({
        block: 'paragraph',
        headingLevel: null,
        list: null,
        blockquote: false,
      })
      select(editor, 'title', undefined, 0)
      expect(formatOf(editor)).toMatchObject({
        block: 'heading',
        headingLevel: 2,
      })
      select(editor, 'code', undefined, 0)
      expect(formatOf(editor).block).toBe('code_block')

      const view = viewOf(editor)
      let hr = -1
      view.state.doc.forEach((node, pos) => {
        if (node.type.name === 'hr') hr = pos
      })
      view.dispatch(
        view.state.tr.setSelection(NodeSelection.create(view.state.doc, hr))
      )
      expect(formatOf(editor).block).toBe('hr')
    }))

  it('should tell the innermost list and the blockquote', () =>
    withEditor('> - a\n>   1. b\n\n- c\n', (editor) => {
      select(editor, 'a', undefined, 0)
      expect(formatOf(editor)).toMatchObject({
        list: 'bullet',
        blockquote: true,
      })
      select(editor, 'b', undefined, 0)
      expect(formatOf(editor)).toMatchObject({
        list: 'ordered',
        blockquote: true,
      })
      select(editor, 'c', undefined, 0)
      expect(formatOf(editor)).toMatchObject({
        list: 'bullet',
        blockquote: false,
      })
    }))

  it('should tell the whole link around a caret', () =>
    withEditor('see [the *docs*](https://a.dev "A") now\n', (editor) => {
      select(editor, 'docs', undefined, 2)
      const { link } = formatOf(editor)
      expect(link).toMatchObject({ href: 'https://a.dev', title: 'A' })
      const { doc } = viewOf(editor).state
      expect(doc.textBetween(link!.from, link!.to)).toBe('the docs')

      select(editor, 'now', undefined, 1)
      expect(formatOf(editor).link).toBeNull()
    }))

  it('should read a state that is passed in', () =>
    withEditor('plain **bold**\n', (editor) => {
      select(editor, 'bold')
      const before = viewOf(editor).state
      select(editor, 'plain')
      expect(
        editor.action((ctx) => getCommonmarkFormat(ctx, before)).strong
      ).toBe(true)
    }))
})

describe('toggleInlineCodeCommand', () => {
  it('should toggle the mark for the next character at a caret', () =>
    withEditor('text\n', (editor) => {
      const view = viewOf(editor)
      select(editor, 'text', undefined, 4)
      expect(call(editor, toggleInlineCodeCommand.key)).toBe(true)
      expect(formatOf(editor).inlineCode).toBe(true)
      view.dispatch(view.state.tr.insertText('x'))
      expect(markdownOf(editor)).toBe('text`x`\n')

      // The code ends at the caret, so the next character is no code.
      expect(formatOf(editor).inlineCode).toBe(false)
      call(editor, toggleInlineCodeCommand.key)
      expect(formatOf(editor).inlineCode).toBe(true)
      call(editor, toggleInlineCodeCommand.key)
      expect(formatOf(editor).inlineCode).toBe(false)
    }))

  it('should not apply in a code block', () =>
    withEditor('```\ncode\n```\n', (editor) => {
      select(editor, 'code', undefined, 1)
      expect(call(editor, toggleInlineCodeCommand.key)).toBe(false)
    }))
})

describe('toggle list commands', () => {
  it('should wrap blocks in a list and lift them out again', () =>
    withEditor('a\n\nb\n\nc\n', (editor) => {
      select(editor, 'a', 'b')
      expect(call(editor, toggleBulletListCommand.key)).toBe(true)
      expect(markdownOf(editor)).toBe('* a\n* b\n\nc\n')
      expect(formatOf(editor).list).toBe('bullet')

      expect(call(editor, toggleBulletListCommand.key)).toBe(true)
      expect(markdownOf(editor)).toBe('a\n\nb\n\nc\n')
      expect(formatOf(editor).list).toBeNull()
    }))

  it('should turn a list into the other kind', () =>
    withEditor('- a\n- b\n- c\n', (editor) => {
      select(editor, 'b', undefined, 0)
      call(editor, toggleOrderedListCommand.key)
      expect(markdownOf(editor)).toBe('1. a\n2. b\n3. c\n')
      expect(formatOf(editor).list).toBe('ordered')

      call(editor, toggleBulletListCommand.key)
      expect(markdownOf(editor)).toBe('* a\n* b\n* c\n')
    }))

  it('should turn the nested list only', () =>
    withEditor('- a\n  - b\n  - c\n', (editor) => {
      select(editor, 'c', undefined, 0)
      call(editor, toggleOrderedListCommand.key)
      expect(markdownOf(editor)).toBe('- a\n  1. b\n  2. c\n')
    }))

  it('should write the labels without the sync plugin', () =>
    withEditor(
      'a\n\nb\n',
      (editor) => {
        select(editor, 'a', 'b')
        call(editor, toggleOrderedListCommand.key)
        const labels: string[] = []
        viewOf(editor).state.doc.descendants((node) => {
          if (node.type.name === 'list_item')
            labels.push(`${node.attrs.listType} ${node.attrs.label}`)
        })
        expect(labels).toEqual(['ordered 1.', 'ordered 2.'])
      },
      commonmark.filter((plugin) => plugin !== syncListOrderPlugin)
    ))

  it('should not apply where a list cannot be', () =>
    withEditor('```\ncode\n```\n', (editor) => {
      select(editor, 'code', undefined, 1)
      expect(call(editor, toggleBulletListCommand.key)).toBe(false)
      expect(markdownOf(editor)).toBe('```\ncode\n```\n')
    }))
})

describe('toggleBlockquoteCommand', () => {
  it('should wrap blocks and lift them out again', () =>
    withEditor('a\n\nb\n', (editor) => {
      select(editor, 'a', undefined, 0)
      call(editor, toggleBlockquoteCommand.key)
      expect(markdownOf(editor)).toBe('> a\n\nb\n')
      expect(formatOf(editor).blockquote).toBe(true)

      call(editor, toggleBlockquoteCommand.key)
      expect(markdownOf(editor)).toBe('a\n\nb\n')
    }))

  it('should lift only the selected blocks', () =>
    withEditor('> a\n>\n> b\n>\n> c\n', (editor) => {
      select(editor, 'b', undefined, 0)
      call(editor, toggleBlockquoteCommand.key)
      expect(markdownOf(editor)).toBe('> a\n\nb\n\n> c\n')
    }))
})

describe('link commands', () => {
  it('should make the selected range a link', () =>
    withEditor('see the docs now\n', (editor) => {
      select(editor, 'the docs')
      expect(call(editor, setLinkCommand.key, { href: 'https://a.dev' })).toBe(
        true
      )
      expect(markdownOf(editor)).toBe('see [the docs](https://a.dev) now\n')
    }))

  it('should change the link around a caret and keep its title', () =>
    withEditor('see [the docs](https://a.dev "A") now\n', (editor) => {
      select(editor, 'docs', undefined, 1)
      call(editor, setLinkCommand.key, { href: 'https://b.dev' })
      expect(markdownOf(editor)).toBe('see [the docs](https://b.dev "A") now\n')

      call(editor, setLinkCommand.key, { href: 'https://b.dev', title: null })
      expect(markdownOf(editor)).toBe('see [the docs](https://b.dev) now\n')
    }))

  it('should insert a new link at a caret outside a link', () =>
    withEditor('see now\n', (editor) => {
      select(editor, 'now', undefined, 0)
      call(editor, setLinkCommand.key, {
        href: 'https://a.dev',
        text: 'docs',
      })
      expect(markdownOf(editor)).toBe('see [docs](https://a.dev)now\n')
    }))

  it('should reject an unsafe target', () =>
    withEditor('see the docs now\n', (editor) => {
      select(editor, 'the docs')
      expect(
        call(editor, setLinkCommand.key, { href: 'javascript:alert(1)' })
      ).toBe(false)
      expect(markdownOf(editor)).toBe('see the docs now\n')
    }))

  it('should remove the whole link around a caret', () =>
    withEditor('see [the docs](https://a.dev) now\n', (editor) => {
      select(editor, 'docs', undefined, 1)
      expect(call(editor, removeLinkCommand.key)).toBe(true)
      expect(markdownOf(editor)).toBe('see the docs now\n')
      expect(call(editor, removeLinkCommand.key)).toBe(false)
    }))

  it('should remove the selected part of a link', () =>
    withEditor('see [the docs](https://a.dev) now\n', (editor) => {
      select(editor, 'docs')
      call(editor, removeLinkCommand.key)
      expect(markdownOf(editor)).toBe('see [the](https://a.dev) docs now\n')
    }))

  it('should find and remove a link in a range that is not the main one', () =>
    withEditor('plain\n\n[link](https://a.dev)\n', (editor) => {
      selectRanges(editor, 'plain', 'link')
      expect(formatOf(editor).link).toMatchObject({ href: 'https://a.dev' })

      expect(call(editor, removeLinkCommand.key)).toBe(true)
      expect(markdownOf(editor)).toBe('plain\n\nlink\n')
    }))

  it('should find the link that starts first in the ranges', () =>
    withEditor(
      '[one](https://one.dev)\n\n[two](https://two.dev)\n',
      (editor) => {
        selectRanges(editor, 'two', 'one')
        expect(formatOf(editor).link).toMatchObject({ href: 'https://one.dev' })
      }
    ))

  it('should make every range a link', () =>
    withEditor('one\n\ntwo\n', (editor) => {
      selectRanges(editor, 'two', 'one')
      expect(call(editor, setLinkCommand.key, { href: 'https://a.dev' })).toBe(
        true
      )
      expect(markdownOf(editor)).toBe(
        '[one](https://a.dev)\n\n[two](https://a.dev)\n'
      )
    }))
})
