import { parserCtx, serializerCtx } from '@milkdown/core'
import { describe, expect, it } from 'vitest'

import { strongSchema } from '..'
import { roundTrip, withEditor } from './test-utils'

// A marker with a letter on one side and punctuation on the other does
// not open or close. `**bold:**text` is plain text for a parser, so the
// serializer must not write a strong node that way.
describe('a mark that ends in punctuation next to a letter', () => {
  const build = (inside: string, before: string, after: string) =>
    withEditor('', (editor) =>
      editor.action((ctx) => {
        const schema = ctx.get(parserCtx)('').type.schema
        const strong = strongSchema.type(ctx).create()
        const nodes = [
          before && schema.text(before),
          schema.text(inside, [strong]),
          after && schema.text(after),
        ].filter((node) => !!node)
        const doc = schema.node('doc', null, [
          schema.node('paragraph', null, nodes),
        ])
        const markdown = ctx.get(serializerCtx)(doc)
        const parsed = ctx.get(parserCtx)(markdown)
        return { markdown, same: parsed.eq(doc) }
      })
    )

  // CJK text that ends in or is wrapped by fullwidth punctuation, and the
  // same shapes in ASCII.
  const colon = '\u7c97\u4f53\uff1a'
  const quoted = '\u201c\u5f15\u7528\u201d'
  const bracketed = '\uff08\u6ce8\uff09'
  const body = '\u6b63\u6587'

  it.each([
    [colon, '', body],
    [quoted, body, body],
    [bracketed, body, body],
    ['bold:', '', 'text'],
    ['(note)', 'see', 'here'],
  ])('reads %s back as strong', async (inside, before, after) => {
    const { markdown, same } = await build(inside, before, after)
    expect(same, markdown).toBe(true)
  })

  it('writes the letter next to the marker as a character reference', async () => {
    const { markdown } = await build(colon, '', body)
    expect(markdown).toBe(`**${colon}**&#x6B63;${body.slice(1)}\n`)
    expect((await build('bold:', '', 'text')).markdown).toBe(
      '**bold:**&#x74;ext\n'
    )
  })

  it('leaves a mark that already reads back as it is', async () => {
    const markdown = `**${body}**${body} __bold__ text\n`
    expect(await roundTrip(markdown)).toBe(markdown)
    expect(await roundTrip('a *b* c _d_ e\n')).toBe('a *b* c _d_ e\n')
  })
})
