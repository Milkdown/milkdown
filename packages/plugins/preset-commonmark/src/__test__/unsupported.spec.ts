import type { MilkdownPlugin } from '@milkdown/ctx'

import { parserCtx } from '@milkdown/core'
import { $remark, getMarkdown, replaceAll } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import {
  commonmark,
  hrAttr,
  hrSchema,
  imageAttr,
  imageSchema,
  insertHrCommand,
  insertHrInputRule,
  insertImageCommand,
  insertImageInputRule,
  remarkUnsupportedPlugin,
  updateImageCommand,
} from '..'
import { roundTrip, withEditor } from './test-utils'

const left = new Set<MilkdownPlugin>(
  [
    imageAttr,
    imageSchema,
    insertImageCommand,
    updateImageCommand,
    insertImageInputRule,
    hrAttr,
    hrSchema,
    insertHrCommand,
    insertHrInputRule,
  ].flat()
)
// The commonmark preset with no image and no thematic break.
const preset = commonmark.filter((plugin) => !left.has(plugin))
const plugins = [preset, remarkUnsupportedPlugin]

const markdown = 'a ![alt](https://example.com/a.png "title") b\n\n---\n\nc\n'

describe('remarkUnsupportedPlugin', () => {
  it('throws on markdown the schema has no node for without the plugin', async () => {
    await expect(roundTrip(markdown, preset)).rejects.toThrow(
      /Cannot match target parser/
    )
  })

  it('keeps the markdown as text', async () => {
    const paragraphs = await withEditor(
      markdown,
      (editor) =>
        editor.action((ctx) => {
          const doc = ctx.get(parserCtx)(markdown)
          const texts: string[] = []
          doc.forEach((node) => {
            expect(node.type.name).toBe('paragraph')
            texts.push(node.textContent)
          })
          return texts
        }),
      ...plugins
    )
    expect(paragraphs).toEqual([
      'a ![alt](https://example.com/a.png "title") b',
      '---',
      'c',
    ])
  })

  it('keeps it inside a list, a blockquote and a mark', async () => {
    const source = '* **![a](b)**\n\n  ***\n\n> ![a](b)\n>\n> ---\n'
    const text = await withEditor(
      source,
      (editor) =>
        editor.action((ctx) => {
          const doc = ctx.get(parserCtx)(source)
          return doc.textBetween(0, doc.content.size, '|', '|')
        }),
      ...plugins
    )
    expect(text).toBe('![a](b)|***|![a](b)|---')
  })

  it('writes the text so that it stays text', async () => {
    await withEditor(
      'x',
      async (editor) => {
        editor.action(replaceAll(markdown))
        const written = editor.action(getMarkdown())
        expect(written).toBe(
          'a !\\[alt]\\(https://example.com/a.png "title") b\n\n\\---\n\nc\n'
        )
        // The text reads back as the same text, with a parser that knows
        // the nodes too.
        expect(await roundTrip(written)).toBe(written)
      },
      ...plugins
    )
  })

  it('keeps a reference to a definition with the URL of the definition', async () => {
    // `remarkInlineLinkPlugin` replaces the reference with an image that
    // has no position in the markdown, and takes the definition out.
    const source =
      'before ![alt][pic] after\n\n[pic]: https://example.com/a.png\n'
    await withEditor(
      'x',
      async (editor) => {
        editor.action(replaceAll(source))
        const written = editor.action(getMarkdown())
        expect(written).toBe(
          'before !\\[alt]\\(https://example.com/a.png) after\n'
        )
        expect(await roundTrip(written)).toBe(written)
      },
      ...plugins
    )
  })

  it('writes a node that a plugin made, and takes out one it cannot write', async () => {
    const made = $remark('made', () => () => (tree) => {
      const children = tree.children as { type: string }[]
      children.push({ type: 'thematicBreak' }, { type: 'unknownBlock' })
    })
    const texts = await withEditor(
      'a',
      (editor) =>
        editor.action((ctx) => {
          const out: string[] = []
          ctx
            .get(parserCtx)('a')
            .forEach((node) => {
              out.push(node.textContent)
            })
          return out
        }),
      preset,
      made,
      remarkUnsupportedPlugin
    )
    expect(texts).toEqual(['a', '***'])
  })

  it('leaves the markdown the schema knows as it is', async () => {
    const known = '# a\n\n* b\n\n> c `d` **e**\n'
    expect(await roundTrip(known, ...plugins)).toBe(known)
  })
})
