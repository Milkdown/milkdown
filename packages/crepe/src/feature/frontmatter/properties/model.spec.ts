import { describe, expect, test } from 'vitest'

import type {
  Property,
  PropertyEdit,
  PropertyType,
  SourceReason,
} from './model'

import { readProperties, writeProperty } from './model'
import { countMarkerLines, typedInYaml11 } from './scalar'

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
      expect(write('k: 1', edit(''))).toBe('k:')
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
      expect(write('k: 2026-01-01', edit(''))).toBe('k:')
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
      // The first item of an empty list makes a block list, unless the
      // other lists are flow lists or a comment follows the list.
      expect(write('k: []', add('c'))).toBe('k:\n  - c')
      expect(write('k: [ ]\nz: 1', add('c'))).toBe('k:\n  - c\nz: 1')
      expect(write('l:\n    - x\nk: []', add('c'))).toBe(
        'l:\n    - x\nk:\n    - c'
      )
      expect(write('k: []\nl: [x]', add('c'))).toBe('k: [c]\nl: [x]')
      expect(write('k: [] # x', add('c'))).toBe('k: [c] # x')
      expect(write('{k: []}', add('c'))).toBe('{k: [c]}')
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
      // The only item goes with the comma after it.
      expect(write('k: [a,]', remove(0))).toBe('k: []')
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

describe('whole properties', () => {
  describe('addProperty', () => {
    const add = (key: string, type: PropertyType = 'text'): PropertyEdit => ({
      kind: 'addProperty',
      key,
      type,
    })

    test('adds a line with the empty value of each type', () => {
      expect(write('a: 1', add('k'))).toBe('a: 1\nk:')
      expect(write('a: 1', add('k', 'number'))).toBe('a: 1\nk:')
      expect(write('a: 1', add('k', 'date'))).toBe('a: 1\nk:')
      expect(write('a: 1', add('k', 'datetime'))).toBe('a: 1\nk:')
      expect(write('a: 1', add('k', 'checkbox'))).toBe('a: 1\nk: false')
      expect(write('a: 1', add('k', 'list'))).toBe('a: 1\nk: []')
      expect(properties('a: 1\nk: []')[1]).toMatchObject({ type: 'list' })
    })

    test('keeps the end of the text, the line breaks and the indentation', () => {
      expect(write('a: 1\n', add('k'))).toBe('a: 1\nk:\n')
      expect(write('a: 1\r\nb: 2', add('k'))).toBe('a: 1\r\nb: 2\r\nk:')
      expect(write('  a: 1\n  b: 2\n', add('k'))).toBe('  a: 1\n  b: 2\n  k:\n')
    })

    test('goes after the last property, before the comments at the end', () => {
      expect(write('a: 1 # c\n\n# end\n', add('k'))).toBe(
        'a: 1 # c\nk:\n\n# end\n'
      )
      // An indented comment after a list is in the list.
      expect(write('a:\n  - x\n  # in\n# end', add('k'))).toBe(
        'a:\n  - x\n  # in\nk:\n# end'
      )
      expect(write('a: |\n  x\n  y', add('k'))).toBe('a: |\n  x\n  y\nk:')
      expect(write('a: |+\n  x\n\n', add('k'))).toBe('a: |+\n  x\n\nk:\n')
    })

    test('adds to an empty text, or after comments with a blank line', () => {
      expect(write('', add('k', 'list'))).toBe('k: []')
      expect(write('\n', add('k'))).toBe('k:\n')
      expect(write('# c', add('k'))).toBe('# c\n\nk:')
      expect(write('# c\r\n', add('k'))).toBe('# c\r\n\r\nk:\r\n')
    })

    test('adds to a flow map', () => {
      expect(write('{a: 1}', add('k'))).toBe('{a: 1, k}')
      expect(write('{a: 1,b: 2}', add('k', 'checkbox'))).toBe(
        '{a: 1,b: 2,k: false}'
      )
      expect(write('{}', add('k', 'list'))).toBe('{k: []}')
      expect(write('{a: 1}', add('a,b'))).toBe('{a: 1, "a,b"}')
    })

    test.each([
      ['a: b', '"a: b"'],
      ['#x', '"#x"'],
      [' lead', '" lead"'],
      ['trail ', '"trail "'],
      ['true', '"true"'],
      ['1', '"1"'],
      ['null', '"null"'],
      ['yes', '"yes"'],
      ['- x', '"- x"'],
      ['\u6807\u9898', '\u6807\u9898'],
      ['🎉 emoji', '🎉 emoji'],
      ["it's", "it's"],
      ['a"b', 'a"b'],
    ])('quotes the key %j when it needs quotes', (key, source) => {
      expect(write('a: 1', add(key))).toBe(`a: 1\n${source}:`)
      expect(properties(`a: 1\n${source}:`)[1]!.key).toBe(key)
    })

    test('quotes a key with the quote that the keys use the most', () => {
      expect(write("'a': 1", add('true'))).toBe("'a': 1\n'true':")
      expect(write("a: 'x'", add('true'))).toBe("a: 'x'\n'true':")
      expect(write('"a": \'x\'', add('true'))).toBe('"a": \'x\'\n"true":')
    })

    test('refuses an empty key and a key that is there', () => {
      expect(writeProperty('a: 1', add(''))).toEqual({
        kind: 'invalid',
        reason: 'empty',
      })
      expect(writeProperty('a: 1', add('a'))).toEqual({
        kind: 'invalid',
        reason: 'exists',
      })
    })
  })

  describe('removeProperty', () => {
    const remove = (key: string): PropertyEdit => ({
      kind: 'removeProperty',
      key,
    })

    test('removes the lines of the key and the value', () => {
      expect(write('a: 1\nk: 2\nb: 3', remove('k'))).toBe('a: 1\nb: 3')
      expect(write('a: 1\nk: 2', remove('k'))).toBe('a: 1')
      expect(write('a: 1\nk: 2\n', remove('k'))).toBe('a: 1\n')
      expect(write('k: 2\nb: 3', remove('k'))).toBe('b: 3')
      expect(write('a: 1\r\nk: 2\r\nb: 3', remove('k'))).toBe('a: 1\r\nb: 3')
    })

    test('removes a value with lines', () => {
      expect(write('k: |\n  x\n  y\nb: 1', remove('k'))).toBe('b: 1')
      expect(write('k:\n  - x # c\n  # in\n  - y\nb: 1', remove('k'))).toBe(
        'b: 1'
      )
      expect(write('k: [x,\n  y] # c\nb: 1', remove('k'))).toBe('b: 1')
      expect(write('k: plain\n  more\nb: 1', remove('k'))).toBe('b: 1')
    })

    test('removes the comments that belong to the key', () => {
      // The comment at the end of the line, and the comment lines
      // directly above the key.
      expect(
        write('a: 1\n# about k\n# more\nk: 2 # c\nb: 3', remove('k'))
      ).toBe('a: 1\nb: 3')
      // A blank line keeps a comment apart.
      expect(write('a: 1\n# about a\n\nk: 2\nb: 3', remove('k'))).toBe(
        'a: 1\n# about a\n\nb: 3'
      )
      // The comment above the next key stays with it.
      expect(write('k: 2\n# about b\nb: 3', remove('k'))).toBe(
        '# about b\nb: 3'
      )
      // An indented comment after a list is in the list.
      expect(write('k:\n  - x\n  # in\nb: 3', remove('k'))).toBe('b: 3')
      // A comment block on the first line of the text belongs to the
      // text, not to the first key.
      expect(write('# top\nk: 2\nb: 3', remove('k'))).toBe('# top\nb: 3')
      expect(write('a: 1\n# about k\nk: 2', remove('k'))).toBe('a: 1')
    })

    test('keeps one group of blank lines, but not at the ends of the text', () => {
      expect(write('a: 1\n\nk: 2\n\nb: 3', remove('k'))).toBe('a: 1\n\nb: 3')
      expect(write('k: 1\n\nb: 2', remove('k'))).toBe('b: 2')
      expect(write('title: a\n\n# about b\nb: 1', remove('title'))).toBe(
        '# about b\nb: 1'
      )
      expect(write('a: 1\n\nk: 2', remove('k'))).toBe('a: 1')
      expect(write('a: 1\n\nk: 2\n', remove('k'))).toBe('a: 1\n')
      expect(write('a: 1\n\n# c\nk: 2\n\n', remove('k'))).toBe('a: 1\n\n')
    })

    test('keeps the value of a block before it', () => {
      expect(write('a: |+\n  x\n\nk: 2', remove('k'))).toBe('a: |+\n  x\n\n')
      expect(write('a: |\n  x\nk: 2', remove('k'))).toBe('a: |\n  x')
    })

    test('leaves an empty text, or the comments of no key', () => {
      expect(write('k: 1', remove('k'))).toBe('')
      expect(write('k: 1\n', remove('k'))).toBe('')
      expect(write('# top\n\nk: 1\n', remove('k'))).toBe('# top\n')
      expect(properties('# top\n')).toEqual([])
    })

    test('removes a pair of a flow map', () => {
      expect(write('{a: 1, k: 2, b: 3}', remove('k'))).toBe('{a: 1, b: 3}')
      expect(write('{a: 1, k: 2}', remove('k'))).toBe('{a: 1}')
      expect(write('{k: 2}', remove('k'))).toBe('{}')
      expect(write('{a: 1, k}', remove('k'))).toBe('{a: 1}')
      // The comma before the last pair cannot go without the comment.
      expect(write('{a: 1, # c\n k: 2}', remove('k'))).toBe('<failed>')
    })

    test('removes the only pair of a flow map with the comma after it', () => {
      expect(write('{k: 1,}', remove('k'))).toBe('{}')
      expect(write('{ k: 1 , }', remove('k'))).toBe('{  }')
      expect(write('{k,}', remove('k'))).toBe('{}')
      expect(write('{ # a\n k: 1, # b\n}', remove('k'))).toBe('{ # a\n  # b\n}')
    })

    test('refuses a key that is not there', () => {
      expect(write('a: 1', remove('k'))).toBe('<stale>')
    })
  })

  describe('rename', () => {
    const rename = (name: string, key = 'k'): PropertyEdit => ({
      kind: 'rename',
      key,
      name,
    })

    test('changes only the source of the key', () => {
      expect(write('# c\nk:   1 # n\nb: 2', rename('title'))).toBe(
        '# c\ntitle:   1 # n\nb: 2'
      )
      expect(write('k:\n  - x\n', rename('tags'))).toBe('tags:\n  - x\n')
      expect(write('{a: 1, k}', rename('b c'))).toBe('{a: 1, b c}')
    })

    test('keeps the quotes of the key when they can hold the name', () => {
      expect(write('"k": 1', rename('b'))).toBe('"b": 1')
      expect(write("'k': 1", rename("it's"))).toBe("'it''s': 1")
      expect(write('k: 1', rename('true'))).toBe('"true": 1')
      expect(write('k: 1', rename('a: b'))).toBe('"a: b": 1')
      expect(write('{k: 1}', rename('a,b'))).toBe('{"a,b": 1}')
    })

    test('writes nothing for the same name, and refuses a key that is there', () => {
      expect(write('k: 1', rename('k'))).toBe('<unchanged>')
      expect(writeProperty('k: 1\nb: 2', rename('b'))).toEqual({
        kind: 'invalid',
        reason: 'exists',
      })
      expect(writeProperty('k: 1', rename(''))).toEqual({
        kind: 'invalid',
        reason: 'empty',
      })
      expect(write('k: 1', rename('x', 'none'))).toBe('<stale>')
    })
  })

  describe('changeType', () => {
    const to = (type: PropertyType, key = 'k'): PropertyEdit => ({
      kind: 'changeType',
      key,
      type,
    })

    test('converts a value when it converts cleanly', () => {
      expect(write('k: "12" # c', to('number'))).toBe('k: 12 # c')
      expect(write('k: 12 # c', to('text'))).toBe('k: "12" # c')
      expect(write('k: 0x1F', to('text'))).toBe('k: "0x1F"')
      expect(write('k: 1.0', to('text'))).toBe('k: "1.0"')
      expect(write('k: [0x1F]', to('text'))).toBe('k: "0x1F"')
      expect(write('k: True', to('text'))).toBe('k: "True"')
      expect(write('k: 2026-01-15 09:30', to('text'))).toBe(
        'k: "2026-01-15 09:30"'
      )
      expect(write("k: 'true'", to('checkbox'))).toBe('k: true')
      expect(write('k: true', to('text'))).toBe('k: "true"')
      expect(write('k: "2026-01-15"', to('date'))).toBe('k: 2026-01-15')
      expect(write('k: 2026-01-15', to('text'))).toBe('k: "2026-01-15"')
      expect(write('k: 2026-01-15', to('datetime'))).toBe('k: 2026-01-15T00:00')
      expect(write('k: 2026-01-15 10:30', to('date'))).toBe('k: 2026-01-15')
      expect(write('k: "2026-01-15 10:30"', to('datetime'))).toBe(
        'k: 2026-01-15T10:30'
      )
    })

    test('uses the empty value when the value does not convert', () => {
      expect(write('k: abc', to('number'))).toBe('k:')
      expect(write('k: abc', to('checkbox'))).toBe('k: false')
      expect(write('k: yes', to('checkbox'))).toBe('k: false')
      expect(write('k: 12 # c', to('date'))).toBe('k: # c')
      expect(write('k: true', to('number'))).toBe('k:')
      // A flow map has no empty value with a colon.
      expect(write('{k: abc}', to('number'))).toBe('{k: null}')
      expect(write('k: | # c\n  x\nb: 1', to('number'))).toBe('k: # c\nb: 1')
      // An empty value stays empty: the table keeps the type.
      expect(write('k:', to('number'))).toBe('<unchanged>')
      expect(write('k: ~', to('date'))).toBe('<unchanged>')
      expect(write('k:', to('checkbox'))).toBe('k: false')
    })

    test('makes a list of a value, as a block list', () => {
      expect(write('k: hello # c\nb: 1', to('list'))).toBe(
        'k: # c\n  - hello\nb: 1'
      )
      expect(write('k: 12', to('list'))).toBe('k:\n  - 12')
      expect(write('k: True', to('list'))).toBe('k:\n  - True')
      expect(write('k: "a, b"', to('list'))).toBe('k:\n  - "a, b"')
      expect(write("k: 'x'", to('list'))).toBe("k:\n  - 'x'")
      // A text with lines gives an item for each line.
      expect(write('k: |\n  x\n\n  z\nb: 1', to('list'))).toBe(
        'k:\n  - x\n  - z\nb: 1'
      )
      expect(write('k: | # c\n  x\nb: 1', to('list'))).toBe(
        'k: # c\n  - x\nb: 1'
      )
      // An empty value gives an empty list.
      expect(write('k:\nb: 1', to('list'))).toBe('k: []\nb: 1')
      expect(write('k: ~ # c', to('list'))).toBe('k: [] # c')
    })

    test('keeps a comment between the key and the value', () => {
      const text = 'k:\n  # keep\n  12\nz: 1'
      expect(write(text, to('list'))).toBe('<failed>')
      expect(write(text, { kind: 'number', key: 'k', text: '' })).toBe(
        'k:\n  # keep\n  null\nz: 1'
      )
      expect(write(text, to('text'))).toBe('k:\n  # keep\n  "12"\nz: 1')
    })

    test('makes a flow list when the other lists are flow lists', () => {
      expect(write('k: x\nl: [a]', to('list'))).toBe('k: [x]\nl: [a]')
      expect(write('l:\n    - a\nk: x', to('list'))).toBe(
        'l:\n    - a\nk:\n    - x'
      )
      expect(write('{k: x, b}', to('list'))).toBe('{k: [x], b}')
      expect(write('{a: 1, k}', to('list'))).toBe('{a: 1, k: []}')
    })

    test('makes a value of a list', () => {
      expect(write('k: [a, b] # c', to('text'))).toBe('k: a, b # c')
      expect(write('k: # c\n  - a\n  - b\nz: 1', to('text'))).toBe(
        'k: a, b # c\nz: 1'
      )
      expect(write('k: [5]', to('number'))).toBe('k: 5')
      expect(write('k: [5, 6] # c', to('number'))).toBe('k: # c')
      expect(write('k: # c\n  - a\n  - b\nz: 1', to('number'))).toBe(
        'k: # c\nz: 1'
      )
      expect(write('k:\n  - true\n', to('checkbox'))).toBe('k: true\n')
      expect(write('k: [2026-01-15]', to('date'))).toBe('k: 2026-01-15')
      expect(write('k: []', to('text'))).toBe('k:')
      expect(write('k: [a]', to('text'))).toBe('k: a')
    })

    test('keeps a list with a comment that a value cannot keep', () => {
      expect(write('k:\n  - a\n  # keep\n  - b\nz: 1', to('text'))).toBe(
        '<failed>'
      )
      expect(write('k:\n  - a # c\n  - b\nz: 1', to('text'))).toBe('<failed>')
      expect(write('k:\n  - a\n  - b # c\nz: 1', to('text'))).toBe('<failed>')
      expect(write('k:\n  # c\n  - a\nz: 1', to('text'))).toBe('<failed>')
      expect(write('k:\n  - 5 # c\nz: 1', to('number'))).toBe('<failed>')
      expect(write('k:\n  - a # c\nz: 1', to('number'))).toBe('<failed>')
      expect(write('k: [a, # c\n  b]', to('text'))).toBe('<failed>')
      // A comment after the lines of the list is not in the change.
      expect(write('k:\n  - a\n  # c\nz: 1', to('text'))).toBe(
        'k: a\n  # c\nz: 1'
      )
    })

    test('makes a value of a list with a `#` that is not a comment', () => {
      expect(write('k:\n  - a#b\n  - c\nz: 1', to('text'))).toBe(
        'k: a#b, c\nz: 1'
      )
      expect(write('k: # c\n  - "a # b"\nz: 1', to('text'))).toBe(
        'k: "a # b" # c\nz: 1'
      )
      expect(write('k: ["a # b", c#d]', to('text'))).toBe('k: "a # b, c#d"')
    })

    test('writes nothing for the same type', () => {
      expect(write('k: x', to('text'))).toBe('<unchanged>')
      expect(write('k: [x]', to('list'))).toBe('<unchanged>')
      expect(write('k: x', to('text', 'none'))).toBe('<stale>')
    })
  })
})

describe('whole properties: edge cases', () => {
  const add = (key: string, type: PropertyType = 'text'): PropertyEdit => ({
    kind: 'addProperty',
    key,
    type,
  })
  const remove = (key: string): PropertyEdit => ({
    kind: 'removeProperty',
    key,
  })
  const rename = (name: string, key = 'k'): PropertyEdit => ({
    kind: 'rename',
    key,
    name,
  })
  const to = (type: PropertyType, key = 'k'): PropertyEdit => ({
    kind: 'changeType',
    key,
    type,
  })
  const TYPES: PropertyType[] = [
    'text',
    'number',
    'checkbox',
    'date',
    'datetime',
    'list',
  ]

  // Texts that start or end with blank lines, are empty, or have only
  // blank lines. Each operation must end on them.
  const EDGES = [
    '',
    '\n',
    '\n\n',
    ' \n',
    '\r\n\r\n',
    '\nk: 1',
    '\n\nk: 1',
    '\n# c\nk: 1',
    'k: 1\n\n',
    '\n\nk: 1\n\n',
    '\r\nk: 1\r\n\r\n',
    '# c\n\n',
  ]

  test.each(EDGES)('ends each operation on %j', (text) => {
    const has = properties(text).some((property) => property.key === 'k')
    for (const type of TYPES)
      expect(writeProperty(text, add('m', type)).kind).toBe('write')
    expect(writeProperty(text, remove('k')).kind).toBe(has ? 'write' : 'stale')
    expect(writeProperty(text, rename('r')).kind).toBe(has ? 'write' : 'stale')
    for (const type of TYPES) {
      const kind = writeProperty(text, to(type)).kind
      expect(['write', 'unchanged', has ? 'write' : 'stale']).toContain(kind)
    }
  })

  test('adds and removes on texts with blank lines at the start', () => {
    expect(write('\n# c\nk: 1', add('m'))).toBe('\n# c\nk: 1\nm:')
    expect(write('\n# c\nk: 1', remove('k'))).toBe('')
    expect(write('\n\nk: 1', remove('k'))).toBe('')
    expect(write('\n\nk: 1\nb: 2', remove('k'))).toBe('\n\nb: 2')
  })

  test('quotes a key that starts with --- or ...', () => {
    expect(write('a: 1', rename('---', 'a'))).toBe('"---": 1')
    expect(write('a: 1', add('...', 'checkbox'))).toBe('a: 1\n"...": false')
    expect(write('a: 1', add('---x'))).toBe('a: 1\n"---x":')
    expect(write('a: 1', add('--x'))).toBe('a: 1\n--x:')
  })

  test('quotes a text with a colon in a flow context', () => {
    expect(write('{a: 1}', add('a:b'))).toBe('{a: 1, "a:b"}')
    expect(write('{k: 1}', rename('a:b'))).toBe('{"a:b": 1}')
    expect(write('{k: x}', { kind: 'text', key: 'k', text: 'b:c' })).toBe(
      '{k: "b:c"}'
    )
    expect(write('k: [x]', { kind: 'addItem', key: 'k', text: 'a:b' })).toBe(
      'k: [x, "a:b"]'
    )
    // In a block map, a plain text with a colon is fine.
    expect(write('a: 1', add('a:b'))).toBe('a: 1\na:b:')
  })

  test('makes a block list for items with a colon', () => {
    expect(write('k: 2026-01-15T09:30\nl: [a]', to('list'))).toBe(
      'k:\n  - 2026-01-15T09:30\nl: [a]'
    )
    expect(write('{k: 2026-01-15T09:30}', to('list'))).toBe(
      '{k: ["2026-01-15T09:30"]}'
    )
  })

  test('refuses a datetime in a flow map', () => {
    expect(writeProperty('{k: 2026-01-01}', to('datetime'))).toEqual({
      kind: 'invalid',
      reason: 'flow',
    })
    expect(
      writeProperty('{k: x}', {
        kind: 'datetime',
        key: 'k',
        text: '2026-01-01T10:00',
      })
    ).toEqual({ kind: 'invalid', reason: 'flow' })
    expect(write('{k: 2026-01-01}', to('date', 'k'))).toBe('<unchanged>')
  })

  test('removes a property after a block that keeps its line breaks', () => {
    expect(write('a: |+\n  x\nk: 1\n\n# end', remove('k'))).toBe(
      'a: |+\n  x\n# end'
    )
    expect(properties('a: |+\n  x\n# end')[0]).toMatchObject({ value: 'x\n' })
  })

  test('refuses a key that is too long', () => {
    const long = 'x'.repeat(1025)
    expect(writeProperty('a: 1', add(long))).toEqual({
      kind: 'invalid',
      reason: 'long',
    })
    expect(writeProperty('k: 1', rename(long))).toEqual({
      kind: 'invalid',
      reason: 'long',
    })
    expect(write('a: 1', add('x'.repeat(1024)))).toBe(
      `a: 1\n${'x'.repeat(1024)}:`
    )
  })

  test('drops the quotes that a rename added, and keeps the ones of the user', () => {
    const quoted = write('ok: 1', rename('yes', 'ok'))
    expect(quoted).toBe('"yes": 1')
    expect(write(quoted, rename('ok', 'yes'))).toBe('ok: 1')
    expect(write('"a: b": 1', rename('c', 'a: b'))).toBe('c: 1')
    expect(write("'ok': 1", rename('fine', 'ok'))).toBe("'fine': 1")
    for (const name of ['true', 'a: b', '#x', '---', '1', 'it is'])
      expect(write(write('k: 1', rename(name)), rename('k', name))).toBe('k: 1')
  })

  test('keeps the line break of an empty flow map with lines', () => {
    const added = write('{\n}', add('x'))
    expect(added).toBe('{x\n}')
    expect(write(added, remove('x'))).toBe('{\n}')
    expect(write('{ }', add('x'))).toBe('{x}')
  })
})

describe('move', () => {
  const move = (text: string, key: string, index: number) => {
    const result = writeProperty(text, { kind: 'move', key, index })
    if (result.kind === 'write') return result.text
    return `<${result.kind}${'reason' in result && result.reason ? `: ${result.reason}` : ''}>`
  }
  const keys = (text: string) => properties(text).map((p) => p.key)

  test('moves the lines of a property up and down', () => {
    const text = 'a: 1\nb: 2\nc: 3\n'
    expect(move(text, 'c', 0)).toBe('c: 3\na: 1\nb: 2\n')
    expect(move(text, 'a', 2)).toBe('b: 2\nc: 3\na: 1\n')
    expect(move(text, 'b', 0)).toBe('b: 2\na: 1\nc: 3\n')
    expect(keys(move(text, 'a', 1))).toEqual(['b', 'a', 'c'])
  })

  test('writes nothing for the same place, and refuses a bad place', () => {
    expect(move('a: 1\nb: 2', 'a', 0)).toBe('<unchanged>')
    expect(move('only: 1\n', 'only', 0)).toBe('<unchanged>')
    expect(move('a: 1\nb: 2', 'a', 2)).toBe('<invalid>')
    expect(move('a: 1\nb: 2', 'a', -1)).toBe('<invalid>')
    expect(move('a: 1\nb: 2', 'a', 0.5)).toBe('<invalid>')
    expect(move('a: 1\nb: 2', 'x', 0)).toBe('<stale>')
  })

  test('gives the result and the range that changed', () => {
    const result = writeProperty('a: 1\nb: 2\nc: 3\nd: 4', {
      kind: 'move',
      key: 'b',
      index: 2,
    })
    expect(result).toEqual({
      kind: 'write',
      text: 'a: 1\nc: 3\nb: 2\nd: 4',
      from: 5,
      to: 14,
    })
  })

  test('moves the comments that belong to the property', () => {
    // The comment at the end, the comments above, and the comments after
    // the value that are more indented than the key.
    expect(move('a: 1\n# about k\nk: 2 # end\n  # deep\nb: 3', 'k', 2)).toBe(
      'a: 1\nb: 3\n# about k\nk: 2 # end\n  # deep'
    )
    // A comment above the next key stays with it.
    expect(move('k: 1\n# about b\nb: 2\nc: 3', 'c', 1)).toBe(
      'k: 1\nc: 3\n# about b\nb: 2'
    )
    // A list with a comment in it.
    expect(move('k:\n  - x # c\n  # in\n  - y\nb: 1', 'k', 1)).toBe(
      'b: 1\nk:\n  - x # c\n  # in\n  - y'
    )
  })

  test('keeps the comment block of the first line first', () => {
    expect(move('# top\na: 1\nb: 2\n', 'b', 0)).toBe('# top\nb: 2\na: 1\n')
    expect(move('# top\na: 1\nb: 2\n', 'a', 1)).toBe('# top\nb: 2\na: 1\n')
    expect(move('# top\n\na: 1\nb: 2\n', 'b', 0)).toBe('# top\n\nb: 2\na: 1\n')
  })

  test('keeps the comments of a property apart from the first block', () => {
    const text = '# H\na: 1\n# about b\nb: 2'
    // One line break goes between the block of the first line and the
    // comments of a property that come directly after it.
    const down = move(text, 'a', 1)
    expect(down).toBe('# H\n\n# about b\nb: 2\na: 1')
    const back = move(down, 'a', 0)
    expect(back).toBe('# H\n\na: 1\n# about b\nb: 2')
    // From there, a move and a move back give the text back.
    expect(move(back, 'a', 1)).toBe(down)
    expect(move(move(back, 'a', 1), 'a', 0)).toBe(back)
    // The comments of a property that moves to the first place.
    const up = move(text, 'b', 0)
    expect(up).toBe('# H\n\n# about b\nb: 2\na: 1')
    expect(move(up, 'b', 1)).toBe('# H\n\na: 1\n# about b\nb: 2')
    // A removal.
    expect(write(text, { kind: 'removeProperty', key: 'a' })).toBe(
      '# H\n\n# about b\nb: 2'
    )
    // The line break of the text, and a block of many lines.
    expect(move('# H\r\n# more\r\na: 1\r\n# about b\r\nb: 2\r\n', 'a', 1)).toBe(
      '# H\r\n# more\r\n\r\n# about b\r\nb: 2\r\na: 1\r\n'
    )
    // No line break when the comments do not come after the block.
    expect(move('# H\na: 1\nb: 2\n# about c\nc: 3', 'a', 2)).toBe(
      '# H\nb: 2\n# about c\nc: 3\na: 1'
    )
    expect(write('# H\na: 1\nb: 2', { kind: 'removeProperty', key: 'a' })).toBe(
      '# H\nb: 2'
    )
    // Nor for comments of no property.
    expect(
      write('# H\na: 1\n# loose\n\nb: 2', { kind: 'removeProperty', key: 'a' })
    ).toBe('# H\n# loose\n\nb: 2')
  })

  test('gives the comments that come to the first line to the text', () => {
    // With no block on the first line, the comments above a key that
    // moves to the first place make that block. They do not come back
    // with a move back.
    const up = move('a: 1\n# about b\nb: 2', 'b', 0)
    expect(up).toBe('# about b\nb: 2\na: 1')
    expect(move(up, 'b', 1)).toBe('# about b\na: 1\nb: 2')
    // The block of the first line stays first.
    expect(move('# about a\na: 1\nb: 2', 'a', 1)).toBe('# about a\nb: 2\na: 1')
  })

  test('keeps the comments and the blank lines at the end', () => {
    expect(move('a: 1\nb: 2\n\n# end\n', 'a', 1)).toBe('b: 2\na: 1\n\n# end\n')
    expect(move('a: 1\nb: 2\n# end\n\n', 'a', 1)).toBe('b: 2\na: 1\n# end\n\n')
    expect(move('\n\na: 1\nb: 2\n\n\n', 'b', 0)).toBe('\n\nb: 2\na: 1\n\n\n')
  })

  test('keeps the groups of blank lines', () => {
    const text = 'a: 1\nb: 2\n\nc: 3\nd: 4\n'
    // A property joins the group of the last property that it passes.
    expect(move(text, 'd', 1)).toBe('a: 1\nd: 4\nb: 2\n\nc: 3\n')
    expect(move(text, 'a', 2)).toBe('b: 2\n\nc: 3\na: 1\nd: 4\n')
    expect(move(text, 'b', 2)).toBe('a: 1\n\nc: 3\nb: 2\nd: 4\n')
    expect(move(text, 'c', 1)).toBe('a: 1\nc: 3\nb: 2\n\nd: 4\n')
    // A move inside a group passes no group, and a move back gives the
    // text back.
    expect(move(move(text, 'd', 0), 'd', 3)).toBe('a: 1\nb: 2\n\nc: 3\nd: 4\n')
    expect(move(move(text, 'a', 3), 'a', 0)).toBe(text)
    // A property alone in its group joins a group, and its group goes.
    expect(move('x: 1\n\nk: 2\n\ny: 3', 'k', 2)).toBe('x: 1\n\ny: 3\nk: 2')
    expect(move('x: 1\n\nk: 2\n\ny: 3', 'k', 0)).toBe('k: 2\nx: 1\n\ny: 3')
    // No text starts or ends with new blank lines.
    expect(move('a: 1\n\nb: 2\nc: 3', 'a', 1)).toBe('b: 2\na: 1\nc: 3')
    expect(move('a: 1\nb: 2\n\nc: 3', 'c', 1)).toBe('a: 1\nc: 3\nb: 2')
    // The comments of no property stay between their groups.
    expect(move('a: 1\n# loose\n\nb: 2\nc: 3', 'c', 1)).toBe(
      'a: 1\n# loose\n\nc: 3\nb: 2'
    )
    expect(move('a: 1\n# loose\n\nb: 2\nc: 3', 'a', 1)).toBe(
      '# loose\n\nb: 2\na: 1\nc: 3'
    )
  })

  test('keeps the line breaks and the end of the text', () => {
    expect(move('a: 1\nb: 2', 'b', 0)).toBe('b: 2\na: 1')
    expect(move('a: 1\nb: 2', 'a', 1)).toBe('b: 2\na: 1')
    expect(move('a: 1\nb: 2\n', 'b', 0)).toBe('b: 2\na: 1\n')
    expect(move('a: 1\r\nb: 2\r\nc: 3', 'c', 0)).toBe('c: 3\r\na: 1\r\nb: 2')
    expect(move('a: 1\r\nb: 2\r\nc: 3', 'a', 2)).toBe('b: 2\r\nc: 3\r\na: 1')
    expect(move('a: 1\r\n\r\nb: 2\r\n', 'a', 1)).toBe('b: 2\r\na: 1\r\n')
  })

  test('keeps the value of a block that keeps its line breaks', () => {
    expect(move('a: |+\n  x\n\nb: 1\nc: 2', 'c', 1)).toBe(
      'a: |+\n  x\n\nc: 2\nb: 1'
    )
    expect(move('k: 2\na: |+\n  x\n\n', 'k', 1)).toBe('a: |+\n  x\n\nk: 2\n')
    expect(move('a: |+\n  x\n\nk: 2\n', 'k', 0)).toBe('k: 2\na: |+\n  x\n\n')
    // With no line break at the end of the text, the block cannot be
    // the last value.
    expect(move('a: |+\n  x\n\nk: 2', 'k', 0)).toBe('<failed>')
    expect(move('a: >+\n  x\n\nk: 2', 'a', 1)).toBe('<failed>')
    // Nor when blank lines end the text: they go into its value.
    const blank = 'a: |+\n  x\nb: 1\n\n'
    expect(move(blank, 'b', 0)).toBe('<failed>')
    expect(move(blank, 'a', 1)).toBe('<failed>')
    expect(write(blank, { kind: 'removeProperty', key: 'b' })).toBe('<failed>')
  })

  test('keeps blank lines out of a block that keeps its line breaks', () => {
    const text = 'a: |+\n  x\nb: 1\n\nc: 2'
    // Directly after `b`, the blank lines after it would join the value:
    // the block goes to the other side of them.
    expect(move(text, 'a', 1)).toBe('b: 1\n\na: |+\n  x\nc: 2')
    // A property that goes from directly after the block takes the blank
    // lines after it, which would join the value else.
    expect(move(text, 'b', 2)).toBe('a: |+\n  x\nc: 2\nb: 1')
    expect(move(text, 'b', 0)).toBe('b: 1\na: |+\n  x\nc: 2')
    expect(
      write('a: |+\n  x\nb: 1\n\n# end\n', { kind: 'removeProperty', key: 'b' })
    ).toBe('a: |+\n  x\n# end\n')
  })

  test('moves a block scalar and a block list', () => {
    expect(move('a: |\n  one\n  two\nb: 1\n', 'b', 0)).toBe(
      'b: 1\na: |\n  one\n  two\n'
    )
    expect(move('a: |\n  one\n  two\nb: 1', 'a', 1)).toBe(
      'b: 1\na: |\n  one\n  two'
    )
    expect(move('t:\n  - x\n  - y\nb: 1\n', 't', 1)).toBe(
      'b: 1\nt:\n  - x\n  - y\n'
    )
  })

  test('moves the pairs of a flow map, and keeps the separators', () => {
    expect(move('{a: 1, b: 2, c: 3}', 'a', 2)).toBe('{b: 2, c: 3, a: 1}')
    expect(move('{a: 1,  b,c: [x, y]}', 'c', 0)).toBe('{c: [x, y],  a: 1,b}')
    expect(move('{\n  a: 1,\n  b: 2\n}\n', 'b', 0)).toBe(
      '{\n  b: 2,\n  a: 1\n}\n'
    )
    expect(move('{a: 1, b: 2,}', 'a', 1)).toBe('{b: 2, a: 1,}')
    expect(move('# top\n{a: 1, b: 2} # end', 'a', 1)).toBe(
      '# top\n{b: 2, a: 1} # end'
    )
    expect(move(move('{a: 1, b: 2, c: 3}', 'a', 2), 'a', 0)).toBe(
      '{a: 1, b: 2, c: 3}'
    )
    // A pair with no value ends at its colon: the spaces after it stay.
    expect(move('{k1: , k0: 1}', 'k1', 1)).toBe('{k0: 1 , k1:}')
    expect(move(move('{k0: [] , k1:}', 'k0', 1), 'k0', 0)).toBe(
      '{k0: [] , k1:}'
    )
    expect(move(move('{k1:  , k0: 1}', 'k1', 1), 'k1', 0)).toBe(
      '{k1:  , k0: 1}'
    )
  })

  test('refuses a flow map with a comment between its pairs', () => {
    expect(move('{a: 1, # one\n b: 2}', 'b', 0)).toBe('<invalid: comment>')
    expect(move('{ # first\n a: 1, b: 2}', 'b', 0)).toBe('<invalid: comment>')
    expect(move('{a: 1, b: 2 # two\n}', 'a', 1)).toBe('<invalid: comment>')
    // A comment in a value goes with its pair.
    expect(move('{a: [x, # c\n y], b: 2}', 'b', 0)).toBe(
      '{b: 2, a: [x, # c\n y]}'
    )
  })

  test('moves the last property with no line break at the end', () => {
    expect(move('a: 1\nb: 2\nc: 3', 'c', 1)).toBe('a: 1\nc: 3\nb: 2')
    expect(move('a: 1\nb: 2\n\nc: 3', 'a', 2)).toBe('b: 2\n\nc: 3\na: 1')
  })
})

test('countMarkerLines', () => {
  expect(countMarkerLines('a: 1\n---\n...: 2\n  ---')).toBe(2)
  expect(countMarkerLines('a: "---"')).toBe(0)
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
