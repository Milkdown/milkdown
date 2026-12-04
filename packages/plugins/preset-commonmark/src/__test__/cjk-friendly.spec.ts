import { parserCtx, serializerCtx } from '@milkdown/core'
import { describe, expect, it } from 'vitest'

import { commonmark, remarkCjkFriendlyPlugin, strongSchema } from '..'
import { roundTrip, withEditor } from './test-utils'

// CJK text that ends in or is wrapped by fullwidth punctuation.
const colon = '粗体：'
const quoted = '“引用”'
const bracketed = '（注）'
const body = '正文'

const cjk = [commonmark, remarkCjkFriendlyPlugin]

const isStrong = (markdown: string, text: string) =>
  withEditor(
    markdown,
    (editor) =>
      editor.action((ctx) => {
        const doc = ctx.get(parserCtx)(markdown)
        let found = false
        doc.descendants((node) => {
          if (node.text === text && strongSchema.type(ctx).isInSet(node.marks))
            found = true
        })
        return found
      }),
    ...cjk
  )

describe('remarkCjkFriendlyPlugin', () => {
  it.each([
    [`**${colon}**${body}`, colon],
    [`${body}**${quoted}**${body}`, quoted],
    [`${body}**${bracketed}**${body}`, bracketed],
  ])('reads %s as strong', async (markdown, text) => {
    expect(await isStrong(markdown, text)).toBe(true)
    // The parser of CommonMark does not.
    expect(
      await withEditor(markdown, (editor) =>
        editor.action((ctx) => ctx.get(parserCtx)(markdown).textContent)
      )
    ).toBe(markdown)
  })

  it.each([
    `**${colon}**${body}\n`,
    `${body}**${quoted}**${body}\n`,
    `${body}*${bracketed}*${body}\n`,
    `# ${body}**${colon}**${body}\n`,
    `* ${body}**${colon}**${body}\n`,
  ])('writes %s with no character reference', async (markdown) => {
    expect(await roundTrip(markdown, ...cjk)).toBe(markdown)
  })

  const write = (inside: string, after: string) =>
    withEditor(
      '',
      (editor) =>
        editor.action((ctx) => {
          const schema = ctx.get(parserCtx)('').type.schema
          const strong = strongSchema.type(ctx).create()
          const doc = schema.node('doc', null, [
            schema.node('paragraph', null, [
              schema.text(body),
              schema.text(inside, [strong]),
              schema.text(after),
            ]),
          ])
          return ctx.get(serializerCtx)(doc)
        }),
      ...cjk
    )

  it('writes a mark that a command made the same way', async () => {
    expect(await write(colon, body)).toBe(`${body}**${colon}**${body}\n`)
  })

  it('still writes a character reference where the rules need one', async () => {
    // No CJK character is next to the closing marker.
    expect(await write('bold:', 'text')).toBe(`${body}**bold:**&#x74;ext\n`)
  })

  it('leaves text with no CJK character as it is', async () => {
    const markdown = 'a **b** c __d__ e *f* g _h_\n\n* i\n\n1) j\n'
    expect(await roundTrip(markdown, ...cjk)).toBe(markdown)
  })
})
