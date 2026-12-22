import { describe, expect, test } from 'vitest'

import type { Property, PropertyEdit, SourceReason } from './model'

import { readProperties, writeProperty } from './model'
import { typedInYaml11 } from './scalar'

function properties(text: string): Property[] {
  const result = readProperties(text)
  if (result.kind !== 'properties') throw new Error(`source: ${result.reason}`)
  return result.properties
}

// The new text of a write, or the kind of the result.
function write(text: string, edit: PropertyEdit): string {
  const result = writeProperty(text, edit)
  return result.kind === 'write' ? result.text : `<${result.kind}>`
}

describe('readProperties', () => {
  test('reads each type', () => {
    expect(
      properties(
        [
          'title: Hello',
          'count: 3',
          'draft: true',
          'date: 2026-01-01',
          'at: 2026-01-01T10:30',
          'tags: [a, b]',
          'none:',
        ].join('\n')
      )
    ).toEqual([
      {
        key: 'title',
        type: 'text',
        value: 'Hello',
        text: 'Hello',
        multiline: false,
      },
      { key: 'count', type: 'number', value: '3' },
      { key: 'draft', type: 'checkbox', value: true },
      { key: 'date', type: 'date', value: '2026-01-01' },
      { key: 'at', type: 'datetime', value: '2026-01-01T10:30' },
      {
        key: 'tags',
        type: 'list',
        value: [
          { text: 'a', kind: 'string' },
          { text: 'b', kind: 'string' },
        ],
      },
      { key: 'none', type: 'text', value: null, text: '', multiline: false },
    ])
  })

  test('has no property for an empty text or comments only', () => {
    expect(properties('')).toEqual([])
    expect(properties('# a comment\n\n# another')).toEqual([])
    expect(properties('{}')).toEqual([])
  })

  test('reads a flow map', () => {
    expect(properties('{a: x, b: [1, 2], c}').map((p) => p.type)).toEqual([
      'text',
      'list',
      'text',
    ])
  })

  test.each<[string, SourceReason]>([
    ['a: [', 'syntax'],
    ['a: "open', 'syntax'],
    ['a: 1\na: 2', 'duplicate'],
    ['a: 1\n...\nb: 2', 'documents'],
    ['- a\n- b', 'root'],
    ['just text', 'root'],
    ['&x a: 1', 'anchor'],
    ['a: &x 1', 'anchor'],
    ['a: &x [1]', 'anchor'],
    ['a: [&x 1]', 'anchor'],
    ['a: 1\nb: *a', 'alias'],
    ['a: *x', 'alias'],
    ['a: &x 1\nb: *x', 'anchor'],
    ['a: !!str 1', 'tag'],
    ['a: !custom x', 'tag'],
    ['!!map {a: 1}', 'tag'],
    ['a: !!set {x}', 'tag'],
    ['? a\n: 1', 'key'],
    ['{? a : 1}', 'key'],
    ['1: one', 'key'],
    ['true: yes', 'key'],
    ['null: x', 'key'],
    ['[a]: 1', 'key'],
    ['a:\n  b: 1', 'nested'],
    ['a: {b: 1}', 'nested'],
    ['a: [[1]]', 'sequence'],
    ['a:\n  - b: 1', 'sequence'],
    ['a: .inf', 'value'],
    ['a: -.inf', 'value'],
    ['a: .nan', 'value'],
    ['a: 1e400', 'value'],
    ['a: ["x\\ny"]', 'value'],
    ['a:\n  - |\n    x\n', 'value'],
  ])('shows %j as source: %s', (text, reason) => {
    expect(readProperties(text)).toEqual({ kind: 'source', reason })
  })

  describe('types', () => {
    const typeOf = (source: string) => properties(`k: ${source}`)[0]!

    test('text, null included', () => {
      for (const source of ['', '~', 'null', 'Null', 'NULL'])
        expect(typeOf(source)).toMatchObject({ type: 'text', value: null })
      expect(typeOf('"null"')).toMatchObject({ type: 'text', value: 'null' })
    })

    test('YAML 1.2: yes, no, on and off are strings', () => {
      for (const source of ['yes', 'no', 'on', 'off', 'y', 'n'])
        expect(typeOf(source)).toMatchObject({ type: 'text', value: source })
    })

    test('booleans', () => {
      for (const source of ['true', 'True', 'TRUE'])
        expect(typeOf(source)).toMatchObject({ type: 'checkbox', value: true })
      expect(typeOf('false')).toMatchObject({ type: 'checkbox', value: false })
      expect(typeOf('"true"')).toMatchObject({ type: 'text', value: 'true' })
    })

    test('numbers keep their digits, in decimal', () => {
      expect(typeOf('42')).toMatchObject({ type: 'number', value: '42' })
      expect(typeOf('-1.50')).toMatchObject({ type: 'number', value: '-1.5' })
      expect(typeOf('1e3')).toMatchObject({ type: 'number', value: '1000' })
      expect(typeOf('0x1f')).toMatchObject({ type: 'number', value: '31' })
      expect(typeOf('0o17')).toMatchObject({ type: 'number', value: '15' })
      expect(typeOf('+12')).toMatchObject({ type: 'number', value: '12' })
      // Past the safe integers of JavaScript.
      expect(typeOf('12345678901234567890')).toMatchObject({
        type: 'number',
        value: '12345678901234567890',
      })
      // Not a number in YAML 1.2.
      expect(typeOf('1_000')).toMatchObject({ type: 'text', value: '1_000' })
      expect(typeOf('"42"')).toMatchObject({ type: 'text', value: '42' })
    })

    test('dates and datetimes are plain scalars', () => {
      expect(typeOf('2026-01-31')).toMatchObject({ type: 'date' })
      expect(typeOf('2026-01-31T09:05')).toMatchObject({
        type: 'datetime',
        value: '2026-01-31T09:05',
      })
      expect(typeOf('2026-01-31 09:05:07')).toMatchObject({
        type: 'datetime',
        value: '2026-01-31T09:05:07',
      })
      // In quotes, not a real date, with a zone or with fractions: text.
      for (const source of [
        '"2026-01-31"',
        "'2026-01-31'",
        '2026-02-30',
        '2026-13-01',
        '2026-1-1',
        '2026-01-31T24:00',
        '2026-01-31T10:00Z',
        '2026-01-31T10:00:00+08:00',
        '2026-01-31T10:00:00.5',
        '2015-11-10 15:32:14 -0300',
      ])
        expect(typeOf(source)).toMatchObject({ type: 'text' })
    })

    test('lists of scalars', () => {
      expect(typeOf('[a, 1, true, ~, "2"]')).toMatchObject({
        type: 'list',
        value: [
          { text: 'a', kind: 'string' },
          { text: '1', kind: 'number' },
          { text: 'true', kind: 'boolean' },
          { text: '', kind: 'null' },
          { text: '2', kind: 'string' },
        ],
      })
      expect(typeOf('[]')).toMatchObject({ type: 'list', value: [] })
      expect(properties('k:\n  - a\n  -\n')[0]).toMatchObject({
        type: 'list',
        value: [
          { text: 'a', kind: 'string' },
          { text: '', kind: 'null' },
        ],
      })
    })

    test('block scalars are text with lines', () => {
      expect(properties('k: |\n  a\n  b\n')[0]).toEqual({
        key: 'k',
        type: 'text',
        value: 'a\nb\n',
        // The line break that the block clips to is not shown.
        text: 'a\nb',
        multiline: true,
      })
      expect(properties('k: |-\n  a\n')[0]).toMatchObject({
        value: 'a',
        text: 'a',
        multiline: true,
      })
      expect(properties('k: |+\n  a\n\n')[0]).toMatchObject({
        value: 'a\n\n',
        text: 'a\n\n',
      })
      expect(properties('k: >\n  a\n  b\n')[0]).toMatchObject({
        value: 'a b\n',
        text: 'a b',
        multiline: true,
      })
      expect(properties('k: "a\\nb"')[0]).toMatchObject({
        value: 'a\nb',
        multiline: true,
      })
    })

    test('quoted keys and keys in other scripts', () => {
      expect(
        properties('"a key": 1\n\'b\': 2\n\u6807\u9898: 3\n🎉: 4').map(
          (p) => p.key
        )
      ).toEqual(['a key', 'b', '\u6807\u9898', '🎉'])
    })
  })
})

describe('writeProperty', () => {
  describe('text', () => {
    const edit = (text: string): PropertyEdit => ({
      kind: 'text',
      key: 'k',
      text,
    })

    test('keeps a plain value plain', () => {
      expect(write('k: a\n', edit('hello world'))).toBe('k: hello world\n')
      expect(write('k: a', edit('\u65e5\u672c\u8a9e 🎉'))).toBe(
        'k: \u65e5\u672c\u8a9e 🎉'
      )
      expect(write('k: a', edit("it's"))).toBe("k: it's")
    })

    test.each([
      ['true', '"true"'],
      ['False', '"False"'],
      ['123', '"123"'],
      ['1.5', '"1.5"'],
      ['0x1f', '"0x1f"'],
      ['2026-01-01', '"2026-01-01"'],
      ['2026-01-01T10:00', '"2026-01-01T10:00"'],
      ['null', '"null"'],
      ['~', '"~"'],
      ['', '""'],
      [' lead', '" lead"'],
      ['trail ', '"trail "'],
      ['a # b', '"a # b"'],
      ['a: b', '"a: b"'],
      ['- a', '"- a"'],
      ['[a]', '"[a]"'],
      ['{a}', '"{a}"'],
      ['#tag', '"#tag"'],
      ['@at', '"@at"'],
      ['`tick', '"`tick"'],
      ['%p', '"%p"'],
      ['&a', '"&a"'],
      ['*a', '"*a"'],
      ['!a', '"!a"'],
      ['|a', '"|a"'],
      ['>a', '">a"'],
      ["'q", '"\'q"'],
      ['"q', '"\\"q"'],
      // Strings in YAML 1.2, but not in YAML 1.1.
      ['yes', '"yes"'],
      ['off', '"off"'],
      ['y', '"y"'],
      ['1_000', '"1_000"'],
      ['1:20', '"1:20"'],
      ['<<', '"<<"'],
      ['tab\there', 'tab\there'],
      ['bell\u0007', '"bell\\u0007"'],
    ])('quotes %j to keep it a string', (text, source) => {
      expect(write('k: a\n', edit(text))).toBe(`k: ${source}\n`)
      expect(properties(`k: ${source}`)[0]).toMatchObject({
        type: 'text',
        value: text,
      })
    })

    test('keeps the quote style when it can', () => {
      expect(write("k: 'a'", edit('true'))).toBe("k: 'true'")
      expect(write("k: 'a'", edit("it's"))).toBe("k: 'it''s'")
      expect(write('k: "a"', edit('plain'))).toBe('k: "plain"')
      expect(write("k: 'a'", edit('bell\u0007'))).toBe('k: "bell\\u0007"')
    })

    test('quotes with the quote that the document uses the most', () => {
      expect(write("k: a\nb: 'x'\nc: 'y'", edit('true'))).toBe(
        "k: 'true'\nb: 'x'\nc: 'y'"
      )
      expect(write('k: a\nb: \'x\'\nc: "y"', edit('true'))).toBe(
        'k: "true"\nb: \'x\'\nc: "y"'
      )
    })

    test('keeps the comment and the spaces around the value', () => {
      expect(write('k:   a   # note\nb: 1', edit('b'))).toBe(
        'k:   b   # note\nb: 1'
      )
      expect(write('k: a # note', edit('x # y'))).toBe('k: "x # y" # note')
    })

    test('fills an empty value', () => {
      expect(write('k:\nb: 1', edit('v'))).toBe('k: v\nb: 1')
      expect(write('k:', edit('v'))).toBe('k: v')
      expect(write('k:   \nb: 1', edit('v'))).toBe('k:   v\nb: 1')
      expect(write('k: # note\nb: 1', edit('v'))).toBe('k: v # note\nb: 1')
      expect(write('k: ~ # note', edit('v'))).toBe('k: v # note')
      expect(write('{a: 1, k}', edit('v'))).toBe('{a: 1, k: v}')
      expect(write('{a: 1, k: }', edit('v'))).toBe('{a: 1, k: v}')
    })

    test('an empty field on an empty value is no change', () => {
      expect(write('k:', edit(''))).toBe('<unchanged>')
      expect(write('k: ~', edit(''))).toBe('<unchanged>')
      expect(write('k: ""', edit(''))).toBe('<unchanged>')
    })

    test('writes the same value as no change', () => {
      expect(write('k: a', edit('a'))).toBe('<unchanged>')
      expect(write("k: 'a'", edit('a'))).toBe('<unchanged>')
      expect(write('k: |\n  a\n', edit('a'))).toBe('<unchanged>')
    })

    test('quotes in a flow map', () => {
      expect(write('{k: a, b: 1}', edit('x, y'))).toBe('{k: "x, y", b: 1}')
      expect(write('{k: a, b: 1}', edit('x]'))).toBe('{k: "x]", b: 1}')
      expect(write('{k: a, b: 1}', edit('x y'))).toBe('{k: x y, b: 1}')
      expect(write('{k: a}', edit('a\nb'))).toBe('{k: "a\\nb"}')
    })

    test('writes lines as a block scalar', () => {
      expect(write('k: a\nb: 1', edit('x\ny'))).toBe('k: |-\n  x\n  y\nb: 1')
      expect(write('k: |\n  a\nb: 1', edit('x\ny'))).toBe(
        'k: |\n  x\n  y\nb: 1'
      )
      // The indentation of the block stays.
      expect(write('k: |\n    a\nb: 1', edit('x\n\ny'))).toBe(
        'k: |\n    x\n\n    y\nb: 1'
      )
      // A comment on the header stays.
      expect(write('k: |  # note\n  a\n', edit('b'))).toBe(
        'k: |  # note\n  b\n'
      )
      // A folded block stays folded for a line.
      expect(write('k: >\n  a\n  b\n', edit('c d'))).toBe('k: >\n  c d\n')
      expect(write('k: >\n  a\n', edit('c\nd'))).toBe('k: |\n  c\n  d\n')
      // A line that starts with a space needs quotes.
      expect(write('k: |\n  a\n', edit(' x\ny'))).toBe('k: " x\\ny"\n')
      expect(write('k: "a"', edit('x\ny'))).toBe('k: "x\\ny"')
    })

    test('keeps the line breaks of the document', () => {
      expect(write('a: 1\r\nk: |\r\n  a\r\n  b\r\n', edit('x\ny'))).toBe(
        'a: 1\r\nk: |\r\n  x\r\n  y\r\n'
      )
      expect(write('k: a\r\nb: 1', edit('x\ny'))).toBe(
        'k: |-\r\n  x\r\n  y\r\nb: 1'
      )
    })

    test('indents a new block as the document does', () => {
      expect(write('k: a\nl:\n    - x', edit('x\ny'))).toBe(
        'k: |-\n    x\n    y\nl:\n    - x'
      )
    })

    test('writes over a value of another type, but not over a list', () => {
      expect(write('k: 1', edit('x'))).toBe('k: x')
      expect(write('k: 1', edit('2'))).toBe('k: "2"')
      expect(write('k: [a]', edit('x'))).toBe('<stale>')
      expect(write('a: 1', edit('x'))).toBe('<stale>')
      expect(write('k: [', edit('x'))).toBe('<stale>')
    })

    test('writes a text that reads back as exactly what is typed', () => {
      // A clip block does not show its last line break. A text with one
      // line break at its end needs quotes.
      expect(write('k: Hello', edit('Hello\n'))).toBe('k: "Hello\\n"')
      expect(write('k: |\n  Hello\n', edit('Hello\n'))).toBe('k: "Hello\\n"\n')
      expect(write('k: "Hello\\n"', edit('Hello\n'))).toBe('<unchanged>')
      expect(write('k: |\n  a\n', edit('a\nb'))).toBe('k: |\n  a\n  b\n')
      expect(write('k: |-\n  a\n', edit('a\nb'))).toBe('k: |-\n  a\n  b\n')
      expect(write('k: |+\n  a\n\n', edit('a'))).toBe('k: |-\n  a\n')
      // Each text reads back as itself, and a second write is no change.
      for (const start of ['k: a', 'k: |\n  a\n', 'k: |-\n  a', "k: 'a'"])
        for (const text of ['x', 'x\n', 'x\n\n', 'x\ny', 'x\ny\n', '\nx']) {
          const next = write(start, edit(text))
          if (next.startsWith('<')) continue
          expect(properties(next)[0], `${start} ${text}`).toMatchObject({
            text,
          })
          expect(write(next, edit(text))).toBe('<unchanged>')
        }
    })

    test('keeps the comment of a block header with both indicators', () => {
      // A value that starts with a space cannot be a block of this
      // writer, so it is written in quotes, with the comment after it.
      for (const header of ['|-2', '|+2', '|2-', '|2+', '>-2'])
        expect(write(`k: ${header} # note\n  a\n`, edit(' x'))).toBe(
          'k: " x" # note\n'
        )
    })

    test('keeps the comment of a block header for a quoted value', () => {
      expect(write('k: > # c\n  x\n', edit(''))).toBe('k: "" # c\n')
      expect(write('k: |  # c\n  x\nb: 1', edit(' y'))).toBe(
        'k: " y"  # c\nb: 1'
      )
    })
  })

  describe('number', () => {
    const edit = (text: string): PropertyEdit => ({
      kind: 'number',
      key: 'k',
      text,
    })

    test('writes a number in a form that YAML 1.1 also reads', () => {
      expect(write('k: 1 # n', edit('2.50'))).toBe('k: 2.5 # n')
      expect(write('k: 1', edit('-3'))).toBe('k: -3')
      expect(write('k: 1', edit('1e3'))).toBe('k: 1000')
      expect(write('k: 1', edit('1.5e3'))).toBe('k: 1500')
      expect(write('k: 1', edit('-.5'))).toBe('k: -0.5')
      expect(write('k: 1', edit('+.5'))).toBe('k: 0.5')
      expect(write('k: 1', edit('1e21'))).toBe('k: 1.0e+21')
      expect(write('k: 1', edit('1.5e-7'))).toBe('k: 1.5e-7')
      // An integer is written in its usual form.
      expect(write('k: 1', edit('007'))).toBe('k: 7')
      expect(write('k: 1', edit('+5'))).toBe('k: 5')
    })

    test('writes a number over an empty value', () => {
      expect(write('k:', edit('7'))).toBe('k: 7')
      expect(write('k: null # n', edit('7'))).toBe('k: 7 # n')
      expect(write('k: null', edit(''))).toBe('<unchanged>')
    })

    test('keeps the digits of a big integer', () => {
      expect(write('k: 1', edit('12345678901234567891'))).toBe(
        'k: 12345678901234567891'
      )
      expect(
        write('k: 12345678901234567890', edit('12345678901234567890'))
      ).toBe('<unchanged>')
    })

    test('writes the same number as no change', () => {
      expect(write('k: 0x1f', edit('31'))).toBe('<unchanged>')
      expect(write('k: 1.50', edit('1.5'))).toBe('<unchanged>')
      expect(write('k: 1e3', edit('1000'))).toBe('<unchanged>')
    })

    test('refuses what is not a number', () => {
      for (const text of ['abc', '1,5', '0x1f', '.inf', 'NaN', '1e400', '1 2'])
        expect(write('k: 1', edit(text))).toBe('<invalid>')
    })

    test('an empty number is null', () => {
      expect(write('k: 1', edit(''))).toBe('k: null')
      expect(properties('k: null')[0]).toMatchObject({ type: 'text' })
    })
  })

  describe('checkbox', () => {
    const edit = (checked: boolean): PropertyEdit => ({
      kind: 'checkbox',
      key: 'k',
      checked,
    })

    test('keeps the case of the boolean', () => {
      expect(write('k: true # x', edit(false))).toBe('k: false # x')
      expect(write('k: True', edit(false))).toBe('k: False')
      expect(write('k: FALSE', edit(true))).toBe('k: TRUE')
      expect(write('k: true', edit(true))).toBe('<unchanged>')
    })
  })

  describe('date and datetime', () => {
    test('writes a date', () => {
      const edit = (text: string): PropertyEdit => ({
        kind: 'date',
        key: 'k',
        text,
      })
      expect(write('k: 2026-01-01 # d', edit('2027-12-31'))).toBe(
        'k: 2027-12-31 # d'
      )
      expect(write('k: 2026-01-01', edit('2026-01-01'))).toBe('<unchanged>')
      expect(write('k: 2026-01-01', edit('2026-02-30'))).toBe('<invalid>')
      expect(write('k: 2026-01-01', edit('soon'))).toBe('<invalid>')
      expect(write('k: 2026-01-01', edit(''))).toBe('k: null')
    })

    test('writes a datetime with the separator and the seconds it had', () => {
      const edit = (text: string): PropertyEdit => ({
        kind: 'datetime',
        key: 'k',
        text,
      })
      expect(write('k: 2026-01-01 10:00:00', edit('2026-01-02T11:30'))).toBe(
        'k: 2026-01-02 11:30:00'
      )
      expect(write('k: 2026-01-01T10:00', edit('2026-01-02T11:30:00'))).toBe(
        'k: 2026-01-02T11:30'
      )
      expect(write('k: 2026-01-01T10:00', edit('2026-01-02T11:30:05'))).toBe(
        'k: 2026-01-02T11:30:05'
      )
      expect(
        write('k: 2026-01-01T10:00:00', edit('2026-01-01T10:00:00.000'))
      ).toBe('<unchanged>')
      expect(write('k: 2026-01-01T10:00', edit('2026-01-01T10:00:00.5'))).toBe(
        '<invalid>'
      )
      expect(write('k: 2026-01-01T10:00', edit('2026-01-01'))).toBe('<invalid>')
    })
  })

  describe('list', () => {
    const item = (index: number, text: string): PropertyEdit => ({
      kind: 'item',
      key: 'k',
      index,
      text,
    })
    const add = (text: string): PropertyEdit => ({
      kind: 'addItem',
      key: 'k',
      text,
    })
    const remove = (index: number): PropertyEdit => ({
      kind: 'removeItem',
      key: 'k',
      index,
    })

    test('edits an item of a flow list', () => {
      expect(write('k: [a, b] # x', item(1, 'c'))).toBe('k: [a, c] # x')
      expect(write('k: [a, b]', item(0, 'x, y'))).toBe('k: ["x, y", b]')
      expect(write("k: ['a', b]", item(0, 'true'))).toBe("k: ['true', b]")
      expect(write('k: [a, b]', item(0, 'a'))).toBe('<unchanged>')
    })

    test('refuses an edit of an item that has not the text of the field', () => {
      const from = (text: string, to = 'typed'): PropertyEdit => ({
        kind: 'item',
        key: 'k',
        index: 0,
        text: to,
        from: text,
      })
      expect(write('k: [a, b]', from('a'))).toBe('k: [typed, b]')
      // The item `a` went: the field is now at the item `b`.
      expect(write('k: [b]', from('a'))).toBe('<stale>')
      expect(write('k:\n  - b\n', from('a'))).toBe('<stale>')
      expect(write('k: [b]', from('a', ''))).toBe('<stale>')
    })

    test('edits an item of a block list', () => {
      expect(write('k:\n  - a # x\n  - b\n', item(0, 'c'))).toBe(
        'k:\n  - c # x\n  - b\n'
      )
      expect(write('k:\n  - a\n  -\n', item(1, 'c'))).toBe('k:\n  - a\n  - c\n')
    })

    test('keeps the type of a number or a boolean item', () => {
      expect(write('k: [1, 2]', item(1, '3'))).toBe('k: [1, 3]')
      expect(write('k: [1, 2]', item(1, 'x'))).toBe('k: [1, x]')
      expect(write('k: [true]', item(0, 'false'))).toBe('k: [false]')
      expect(write('k: [a]', item(0, '3'))).toBe('k: ["3"]')
    })

    test('adds an item, in the style of the list', () => {
      expect(write('k: [a, b] # x', add('c'))).toBe('k: [a, b, c] # x')
      expect(write('k: [a,b]', add('c'))).toBe('k: [a,b,c]')
      expect(write('k: []', add('c'))).toBe('k: [c]')
      expect(write('k: [ ]', add('c'))).toBe('k: [c]')
      expect(write('k: [\n  a,\n  b\n]', add('c'))).toBe(
        'k: [\n  a,\n  b,\n  c\n]'
      )
      expect(write('k:\n  - a # x\n  - b # y\nz: 1', add('c'))).toBe(
        'k:\n  - a # x\n  - b # y\n  - c\nz: 1'
      )
      expect(write('k:\n- a\n', add('c'))).toBe('k:\n- a\n- c\n')
      expect(write('k:\n    -   a', add('c'))).toBe('k:\n    -   a\n    -   c')
      expect(write('k:\r\n  - a\r\n', add('c'))).toBe(
        'k:\r\n  - a\r\n  - c\r\n'
      )
      // Numbers stay numbers when all items are numbers.
      expect(write('k: [1, 2]', add('3'))).toBe('k: [1, 2, 3]')
      expect(write('k: [1, a]', add('3'))).toBe('k: [1, a, "3"]')
      expect(write('k: [a]', add('true'))).toBe('k: [a, "true"]')
      expect(write('k: [a]', add(''))).toBe('<unchanged>')
    })

    test('removes an item', () => {
      expect(write('k: [a, b, c]', remove(1))).toBe('k: [a, c]')
      expect(write('k: [a, b, c]', remove(2))).toBe('k: [a, b]')
      expect(write('k: [a]', remove(0))).toBe('k: []')
      expect(write('k:\n  - a # x\n  - b\nz: 1', remove(0))).toBe(
        'k:\n  - b\nz: 1'
      )
      expect(write('k:\n  - a\n  - b', remove(1))).toBe('k:\n  - a')
      expect(write('k:\r\n  - a\r\n  - b\r\n', remove(1))).toBe(
        'k:\r\n  - a\r\n'
      )
      // The last item leaves an empty list.
      expect(write('k:\n  - a\nz: 1', remove(0))).toBe('k: []\nz: 1')
      // An empty item text removes the item.
      expect(write('k: [a, b]', item(0, ''))).toBe('k: [b]')
    })

    test('keeps the comments when the only item of a block list goes', () => {
      expect(write('k: # note\n  - a\n', remove(0))).toBe('k: [] # note\n')
      expect(write('k:\n  # note\n  - a\nz: 1', remove(0))).toBe(
        'k: []\n  # note\nz: 1'
      )
      expect(write('k:   # note\r\n  - a\r\n', remove(0))).toBe(
        'k: []   # note\r\n'
      )
    })

    test('keeps a comment between the items of a flow list', () => {
      expect(write('k: [x, # c\n  y]', remove(0))).toBe('k: [ # c\n  y]')
      expect(write('k: [x, # c\n  y, z]', remove(1))).toBe('k: [x, # c\n  z]')
      // The comma before the last item cannot go without the comment.
      expect(write('k: [x, # c\n  y]', remove(1))).toBe('<failed>')
    })

    test('writes the numbers of a list in a form that YAML 1.1 reads', () => {
      expect(write('k: [1, 2]', item(1, '1e3'))).toBe('k: [1, 1000]')
      expect(write('k: [1, 2]', add('007'))).toBe('k: [1, 2, 7]')
    })

    test('refuses an item that is not there', () => {
      expect(write('k: [a]', item(3, 'x'))).toBe('<stale>')
    })
  })

  test('changes only the bytes of the value', () => {
    const text = [
      '# Head',
      '',
      'title:    "Hello"    # the title',
      '',
      '# A list',
      'tags:',
      '    - a',
      '    - b',
      "quote: 'it''s'",
      'end: no newline',
    ].join('\r\n')
    const result = writeProperty(text, {
      kind: 'text',
      key: 'title',
      text: 'Bye',
    })
    expect(result).toMatchObject({ kind: 'write' })
    if (result.kind !== 'write') return
    expect(result.text).toBe(text.replace('"Hello"', '"Bye"'))
    expect(text.slice(result.from, result.to)).toBe('"Hello"')
  })

  test('refuses an edit of a key that is not there', () => {
    expect(write('a: 1', { kind: 'text', key: 'b', text: 'x' })).toBe('<stale>')
  })
})

test('typedInYaml11', () => {
  for (const text of [
    'yes',
    'NO',
    'On',
    '~',
    '0b101',
    '017',
    '1_000',
    '190:20:30',
    '.5',
    '1e3',
    '.Inf',
    '.NaN',
    '2001-12-14t21:59:43.10-05:00',
    '2001-12-14 21:59:43.10 -5',
    '2002-12-14',
  ])
    expect(typedInYaml11(text), text).toBe(true)
  for (const text of ['hello', 'Yess', '1.2.3', 'v1', '12a', '2026-01'])
    expect(typedInYaml11(text), text).toBe(false)
})
