import { editorViewCtx, parserCtx, serializerCtx } from '@milkdown/core'
import { getMarkdown } from '@milkdown/utils'
import { describe, expect, it } from 'vitest'

import {
  commonmark,
  emphasisSchema,
  remarkCjkFriendlyPlugin,
  strongSchema,
} from '..'
import { roundTrip, withEditor } from './test-utils'

// https://github.com/Milkdown/milkdown/issues/2403
// A mark spanning multiple text leaves (because a nested mark splits it)
// must be serialized as one continuous span, not split into pieces.
// Splitting is not only verbose: when the split lands next to punctuation,
// remark-stringify has to escape the delimiters and the output gains
// literal asterisks while losing the original formatting.
describe('nested mark round-trip (#2403)', () => {
  const cases = [
    '**a *b* c**',
    '**a *b*c**',
    '**a, *b* c**',
    '**a *b*, c**',
    '**(better: *proportionate*), mostly-autonomous gate**',
    '*a **b** c*',
    '_a **b** c_',
    '**a `code` b**',
    '[a **b** c](https://example.com)',
    '*a **b*** and `code`',
    // The outer mark opens on the same node as the inner one and must
    // still be serialized outside of it.
    '***a* b**',
    '[*a* b](https://example.com)',
    '[**a** b](https://example.com)',
  ]

  cases.forEach((markdown) => {
    it(`should round-trip ${JSON.stringify(markdown)}`, async () => {
      const output = await roundTrip(markdown)
      expect(output).toBe(`${markdown}\n`)
    })
  })

  // The structural invariant behind the string checks above:
  // parse(serialize(parse(md))) must equal parse(md).
  // This tolerates cosmetic reflow but catches any corruption.
  cases.forEach((markdown) => {
    it(`should keep the document stable for ${JSON.stringify(markdown)}`, async () => {
      await withEditor(markdown, (editor) => {
        const doc = editor.ctx.get(editorViewCtx).state.doc
        const output = editor.action(getMarkdown())
        const parser = editor.ctx.get(parserCtx)
        const reparsed = parser(output)
        expect(
          reparsed.eq(doc),
          `serialized to ${JSON.stringify(output)}`
        ).toBe(true)
      })
    })
  })
})

// A mark keeps its marker where the marker reads back, and takes the
// other marker only where its own marker would not read back. Such marks
// come from an edit, as the markdown of a parsed document reads back.
describe('marks next to a mark with the same marker', () => {
  type Mark = ['strong' | 'emphasis', '*' | '_']
  type Part = [text: string, marks: Mark[]]

  const build = (parts: Part[]) =>
    withEditor('', (editor) =>
      editor.action((ctx) => {
        const schema = ctx.get(parserCtx)('').type.schema
        const types = {
          strong: strongSchema.type(ctx),
          emphasis: emphasisSchema.type(ctx),
        }
        const doc = schema.node('doc', null, [
          schema.node(
            'paragraph',
            null,
            parts.map(([text, marks]) =>
              schema.text(
                text,
                marks.map(([type, marker]) => types[type].create({ marker }))
              )
            )
          ),
        ])
        const markdown = ctx.get(serializerCtx)(doc)
        const parsed = ctx.get(parserCtx)(markdown)
        // The text and the kind of its marks, without the marker.
        const marks = (node: typeof doc) => {
          const result: string[] = []
          node.descendants((child) => {
            if (child.isText)
              result.push(
                `${child.text}:${child.marks.map((m) => m.type.name)}`
              )
          })
          return result.join('|')
        }
        return {
          markdown,
          same: parsed.eq(doc),
          sameMarks: marks(parsed) === marks(doc),
        }
      })
    )

  it('takes the other marker where its own does not read back', async () => {
    // `__a___b_` is plain text: `_` does not open or close inside a word.
    const { markdown, sameMarks } = await build([
      ['a', [['strong', '_']]],
      ['b', [['emphasis', '_']]],
    ])
    expect(markdown).toBe('__a__*b*\n')
    expect(sameMarks, markdown).toBe(true)
  })

  it('keeps the marker where it reads back', async () => {
    const { markdown, same } = await build([
      ['a ', [['emphasis', '*']]],
      [
        'b',
        [
          ['emphasis', '*'],
          ['strong', '*'],
        ],
      ],
      [' c', []],
    ])
    expect(same, markdown).toBe(true)
    expect(markdown).toBe('*a **b*** c\n')
  })
})

// `remarkCjkFriendlyPlugin` takes over the handlers of strong and emphasis
// nodes. Its handlers share the marker context of `remarkMarker`.
describe('marks with remarkCjkFriendlyPlugin', () => {
  it.each(['*a **b*** and `code`', '***a* b**', '**粗体：*强调***正文'])(
    'keeps the markers of %j',
    async (markdown) => {
      expect(
        await roundTrip(markdown, commonmark, remarkCjkFriendlyPlugin)
      ).toBe(`${markdown}\n`)
    }
  )
})
