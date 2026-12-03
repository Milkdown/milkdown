import type * as Prose from '@milkdown/prose'
import type { Node } from '@milkdown/prose/model'

import {
  defaultValueCtx,
  Editor,
  editorViewCtx,
  parserCtx,
} from '@milkdown/core'
import { commonmark } from '@milkdown/preset-commonmark'
import { getMarkdown, setMarkdown } from '@milkdown/utils'
import { describe, expect, it, vi } from 'vitest'

import { gfm } from '..'

// The next call of `computeDocDiff` gives changes that do not lead to the
// parsed document. Every other call is the real one.
const wrongDiff = vi.hoisted(() => ({ next: false }))

vi.mock('@milkdown/prose', async (importOriginal) => {
  const actual = await importOriginal<typeof Prose>()
  return {
    ...actual,
    computeDocDiff: (...args: Parameters<typeof actual.computeDocDiff>) => {
      const changes = actual.computeDocDiff(...args)
      if (!wrongDiff.next) return changes
      wrongDiff.next = false
      // Leave out the last change.
      return changes.slice(0, -1)
    },
  }
})

describe('setMarkdown with changes that do not fit', () => {
  it.each([
    ['without ignoreAttrs', undefined],
    ['with ignoreAttrs', {}],
  ])('replaces the whole document %s', async (_name, ignoreAttrs) => {
    const before = 'a\n\nb\n\nc\n'
    const after = 'a\n\nB\n\nC\n'
    const editor = Editor.make()
      .config((ctx) => ctx.set(defaultValueCtx, before))
      .use(commonmark)
      .use(gfm)
    await editor.create()
    try {
      wrongDiff.next = true
      expect(editor.action(setMarkdown(after, { ignoreAttrs }))).toBe(true)

      const target = editor.ctx.get(parserCtx)(after) as Node
      expect(editor.ctx.get(editorViewCtx).state.doc.eq(target)).toBe(true)
      expect(editor.action(getMarkdown())).toBe(after)
    } finally {
      await editor.destroy()
    }
  })
})
