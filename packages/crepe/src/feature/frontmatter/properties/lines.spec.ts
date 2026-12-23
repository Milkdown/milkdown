import { describe, expect, test } from 'vitest'

import { lineStart, movedOnly, propertyLines, removalRanges } from './lines'

// The text of the lines of the key `key`, whose value ends at the end of
// `value`.
function linesOf(text: string, key: string, value: string, floor = 0) {
  const at = text.indexOf(`${key}:`)
  const end = text.indexOf(value, at) + value.length
  const lines = propertyLines(text, at, end, floor)
  return lines && text.slice(lines.from, lines.to)
}

describe('lineStart', () => {
  test('is 0 on the first line, also when the text starts with a break', () => {
    expect(lineStart('\nk: 1', 0)).toBe(0)
    expect(lineStart('\nk: 1', 1)).toBe(1)
    expect(lineStart('a\nb', 0)).toBe(0)
    expect(lineStart('a\nb', 2)).toBe(2)
    expect(lineStart('', 0)).toBe(0)
  })
})

describe('propertyLines', () => {
  test('has the line of the key and the comment at its end', () => {
    expect(linesOf('a: 1\nk: 2 # c\nb: 3', 'k', '2')).toBe('k: 2 # c')
  })

  test('has the comment lines directly above the key', () => {
    expect(linesOf('a: 1\n# x\n# y\nk: 2\n', 'k', '2')).toBe('# x\n# y\nk: 2')
    expect(linesOf('# x\n\nk: 2', 'k', '2')).toBe('k: 2')
    // A comment more indented than the key is in the value before it.
    expect(linesOf('a:\n  - x\n  # y\nk: 2', 'k', '2')).toBe('k: 2')
  })

  test('leaves a comment block on the first line of the text to the text', () => {
    expect(linesOf('# x\n# y\nk: 2', 'k', '2')).toBe('k: 2')
    // After a blank line at the start, the block belongs to the key.
    expect(linesOf('\n# x\nk: 2', 'k', '2')).toBe('# x\nk: 2')
  })

  test('has the lines of the value and the indented comments after it', () => {
    const text = 'k:\n  - x # c\n  # in\n\n  # after\n# next\nb: 1'
    expect(linesOf(text, 'k', 'x')).toBe('k:\n  - x # c\n  # in\n\n  # after')
    expect(linesOf('k: |\n  x\n  y\n\nb: 1', 'k', 'y\n')).toBe('k: |\n  x\n  y')
  })

  test('stops at the floor', () => {
    const text = 'a: 1\n# x\nk: 2'
    expect(linesOf(text, 'k', '2', text.indexOf('# x') + 1)).toBe('k: 2')
  })

  test('keeps the line breaks out of the lines', () => {
    const text = 'a: 1\r\n# x\r\nk: 2 # c\r\nb: 3'
    expect(linesOf(text, 'k', '2')).toBe('# x\r\nk: 2 # c')
  })

  test('ends on texts with blank lines at their ends', () => {
    expect(linesOf('\nk: 1', 'k', '1')).toBe('k: 1')
    expect(linesOf('\n\nk: 1\n\n', 'k', '1')).toBe('k: 1')
    expect(linesOf('\r\n\r\nk: 1\r\n', 'k', '1')).toBe('k: 1')
  })

  test('is null for a key that does not start its line', () => {
    expect(propertyLines('{k: 1}', 1, 5, 0)).toBeNull()
  })
})

describe('removalRanges', () => {
  // The text after each range, in order.
  const removed = (text: string, key: string, value: string, floor = 0) => {
    const at = text.indexOf(`${key}:`)
    const end = text.indexOf(value, at) + value.length
    return removalRanges(text, propertyLines(text, at, end, floor)!, floor).map(
      ([from, to]) => text.slice(0, from) + text.slice(to)
    )
  }
  const remove = (text: string, key: string, value: string, floor = 0) =>
    removed(text, key, value, floor)[0]

  test('takes the line break after the lines', () => {
    expect(remove('a: 1\nk: 2\nb: 3', 'k', '2')).toBe('a: 1\nb: 3')
    expect(remove('a: 1\r\nk: 2\r\n', 'k', '2')).toBe('a: 1\r\n')
  })

  test('takes the line break before the last lines of the text', () => {
    expect(remove('a: 1\nk: 2', 'k', '2')).toBe('a: 1')
  })

  test('takes the blank lines before the lines at the end of the text', () => {
    expect(remove('a: 1\n\nk: 2', 'k', '2')).toBe('a: 1')
    expect(remove('a: 1\n\nk: 2\n\n', 'k', '2')).toBe('a: 1\n\n')
  })

  test('keeps one group of blank lines between the neighbours', () => {
    expect(remove('a: 1\n\nk: 2\n\nb: 3', 'k', '2')).toBe('a: 1\n\nb: 3')
    expect(remove('a: 1\n\nk: 2\nb: 3', 'k', '2')).toBe('a: 1\n\nb: 3')
    expect(remove('a: 1\nk: 2\n\nb: 3', 'k', '2')).toBe('a: 1\n\nb: 3')
  })

  test('does not leave a new blank line at the start of the text', () => {
    expect(remove('k: 1\n\nb: 2', 'k', '1')).toBe('b: 2')
    expect(remove('\nk: 1\n\nb: 2', 'k', '1')).toBe('\nb: 2')
    expect(remove('# doc\nk: 1\n\nb: 2', 'k', '1')).toBe('# doc\n\nb: 2')
  })

  test('removes all of a text with only blank lines around the property', () => {
    expect(remove('\n\nk: 1\n\n', 'k', '1')).toBe('')
    expect(remove('k: 1', 'k', '1')).toBe('')
  })

  test('keeps the comment block on the first line of the text', () => {
    expect(remove('# Blog post\ntitle: a\nb: 1', 'title', 'a')).toBe(
      '# Blog post\nb: 1'
    )
    expect(remove('# Blog post\ntitle: a', 'title', 'a')).toBe('# Blog post')
  })

  test('keeps what is before the floor', () => {
    const text = 'a: |+\n  x\n\nk: 2'
    expect(remove(text, 'k', '2', text.indexOf('k:'))).toBe('a: |+\n  x\n\n')
  })

  test('can also take the blank lines after the property', () => {
    expect(removed('a: |+\n  x\nk: 1\n\n# end', 'k', '1')).toEqual([
      'a: |+\n  x\n\n# end',
      'a: |+\n  x\n# end',
    ])
  })
})

describe('movedOnly', () => {
  // Whether `next` is `text` with the lines of `block` moved.
  const moved = (text: string, next: string, block: string) => {
    const from = text.indexOf(block)
    return movedOnly(text, next, from, from + block.length)
  }

  test('allows the lines of the block at another place', () => {
    expect(moved('a\nk\nb', 'a\nb\nk', 'k')).toBe(true)
    expect(moved('a\nk\nb', 'k\na\nb', 'k')).toBe(true)
    expect(moved('a\n# c\nk\nb\n', 'a\nb\n# c\nk\n', '# c\nk')).toBe(true)
    // Blank lines can go.
    expect(moved('a\n\nk\nb', 'a\nb\nk', 'k')).toBe(true)
  })

  test('refuses other changes', () => {
    // Another line moved, or the block apart.
    expect(moved('a\nk\nb', 'b\nk\na', 'k')).toBe(false)
    expect(moved('a\n# c\nk\nb', '# c\na\nb\nk', '# c\nk')).toBe(false)
    // A new blank line.
    expect(moved('a\nk\nb', 'a\nb\n\nk', 'k')).toBe(false)
    // The end of the text, or the line breaks.
    expect(moved('a\nk\nb', 'a\nb\nk\n', 'k')).toBe(false)
    expect(moved('a\r\nk\r\nb', 'a\r\nb\nk', 'k')).toBe(false)
    expect(moved('a\nk\nb', 'a\nb\r\nk', 'k')).toBe(false)
    // A changed line.
    expect(moved('a\nk\nb', 'a\nb\nk ', 'k')).toBe(false)
  })
})
