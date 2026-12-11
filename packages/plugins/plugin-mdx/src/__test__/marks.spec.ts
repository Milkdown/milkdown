import { describe, expect, it } from 'vitest'

import { docOf, roundTrip } from './test-utils'

describe('mdx marks', () => {
  it('keeps a mark around a text element', async () => {
    const markdown = '**a <Foo>b</Foo> c**\n'

    expect(await docOf(markdown)).toBe(
      'doc(paragraph(strong("a "), strong(mdx_jsx_text("b")), strong(" c")))'
    )
    expect(await roundTrip(markdown)).toBe(markdown)
  })

  it('keeps a mark in a text element', async () => {
    const markdown = 'a <Foo>**b** c</Foo> d\n'

    expect(await docOf(markdown)).toBe(
      'doc(paragraph("a ", mdx_jsx_text(strong("b"), " c"), " d"))'
    )
    expect(await roundTrip(markdown)).toBe(markdown)
  })

  it('keeps a mark on both sides of the tags', async () => {
    const markdown = '*a **b <Foo>*c* d</Foo> e** f*\n'

    expect(await roundTrip(markdown)).toBe(markdown)
  })

  it('keeps a mark that ends with the text element', async () => {
    const markdown = 'a **b <Foo>c</Foo>** d\n'

    expect(await roundTrip(markdown)).toBe(markdown)
  })

  it('keeps a link around a text element', async () => {
    const markdown = '[a <Foo>b</Foo> c](https://example.com)\n'

    expect(await roundTrip(markdown)).toBe(markdown)
  })

  it('keeps a mark around a text expression', async () => {
    const markdown = '**a {b} c**\n'

    expect(await roundTrip(markdown)).toBe(markdown)
  })

  it('keeps a mark around nested text elements', async () => {
    const markdown = '**a <A>b <B>*c*</B></A> d**\n'

    expect(await roundTrip(markdown)).toBe(markdown)
  })

  it('does not parse a mark that crosses a tag', async () => {
    const markdown = '*a <Foo>b*</Foo>\n'

    expect(await docOf(markdown)).toBe('doc(mdx_invalid("*a <Foo>b*</Foo>"))')
    expect(await roundTrip(markdown)).toBe(markdown)
  })
})
