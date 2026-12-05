import { describe, expect, it } from 'vitest'

import { keepLink } from '../utils'

describe('keepLink', () => {
  it('turns a link whose text is a URL into the bare URL', () => {
    expect(keepLink('[https://a.dev](https://a.de)')).toBe('https://a.dev')
  })

  it('turns an autolink into the bare URL', () => {
    expect(keepLink('see <https://a.dev>x')).toBe('see https://a.devx')
  })

  it('handles every link of a line', () => {
    expect(keepLink('<https://a.dev> [www.b.dev](http://www.b.dev)')).toBe(
      'https://a.dev www.b.dev'
    )
  })

  it('leaves a link with other text alone', () => {
    expect(keepLink('[text](https://a.dev)')).toBe('[text](https://a.dev)')
  })

  // `$&` in a replacement string stands for the whole match. Read that way,
  // the link comes back inside the result and the loop never ends.
  it.each([
    ['<https://a.dev/$&>', 'https://a.dev/$&'],
    ["<https://a.dev/$`$'>", "https://a.dev/$`$'"],
    ['[https://a.dev/$&](https://a.dev)', 'https://a.dev/$&'],
  ])('keeps a replacement pattern in %s literal', (input, output) => {
    expect(keepLink(input)).toBe(output)
  })
})
