import type { MdxPropSpec, MdxPropValue } from '@milkdown/kit/plugin/mdx'

import { describe, expect, test } from 'vitest'

import { commitField, readField, readFields, type FieldInput } from './fields'

const valid = () => true
const invalid = () => false

function commit(
  spec: MdxPropSpec,
  value: MdxPropValue | undefined,
  input: FieldInput,
  check: (source: string) => boolean = valid
) {
  return commitField(readField('p', spec, value), input, value, check)
}

const expr = (expression: string) => ({ expression })

describe('read a field', () => {
  test('a string', () => {
    const field = readField('title', { type: 'string' }, 'Hi')
    expect(field).toMatchObject({
      control: 'text',
      text: 'Hi',
      mismatch: false,
      label: 'title',
    })
  })

  test('the label of the spec', () => {
    expect(readField('a', { type: 'string', label: 'Title' }, 'x').label).toBe(
      'Title'
    )
  })

  test('a number is read with parseMdxLiteral', () => {
    expect(readField('n', { type: 'number' }, expr(' 3 '))).toMatchObject({
      control: 'number',
      text: '3',
      mismatch: false,
    })
    expect(readField('n', { type: 'number' }, expr('-1.5'))).toMatchObject({
      text: '-1.5',
    })
  })

  test('a boolean', () => {
    expect(readField('b', { type: 'boolean' }, true)).toMatchObject({
      control: 'checkbox',
      checked: true,
      mismatch: false,
    })
    expect(readField('b', { type: 'boolean' }, undefined)).toMatchObject({
      checked: false,
    })
    // A literal is read, and not written until the box is used.
    expect(readField('b', { type: 'boolean' }, expr('false'))).toMatchObject({
      checked: false,
      mismatch: false,
    })
    expect(readField('b', { type: 'boolean' }, expr('true'))).toMatchObject({
      checked: true,
      mismatch: false,
    })
  })

  test('an enum', () => {
    const spec: MdxPropSpec = { type: 'enum', options: ['a', 'b'] }
    expect(readField('e', spec, 'b')).toMatchObject({
      control: 'select',
      text: 'b',
      mismatch: false,
    })
  })

  test('an expression is the source without the braces', () => {
    expect(
      readField('x', { type: 'expression' }, expr('() => go(1)'))
    ).toMatchObject({ control: 'raw', text: '() => go(1)', mismatch: false })
  })

  test('the default is a placeholder, not a value', () => {
    expect(
      readField('t', { type: 'string', default: 'Hello' }, undefined)
    ).toMatchObject({ text: '', placeholder: 'Hello' })
    expect(
      readField('n', { type: 'number', default: expr('2') }, undefined)
    ).toMatchObject({ text: '', placeholder: '2' })
    expect(
      readField('e', { type: 'enum', options: ['a'], default: 'a' }, undefined)
    ).toMatchObject({ text: '', placeholder: 'a' })
    // A value hides the placeholder.
    expect(
      readField('t', { type: 'string', default: 'Hello' }, 'x')
    ).toMatchObject({ placeholder: '' })
  })

  test.each<[string, MdxPropSpec, MdxPropValue, string]>([
    ['an expression in a string', { type: 'string' }, expr('t("a")'), 't("a")'],
    ['a bare attribute in a string', { type: 'string' }, true, 'true'],
    ['a non-literal in a number', { type: 'number' }, expr('a + 1'), 'a + 1'],
    ['a string in a number', { type: 'number' }, '3', '"3"'],
    ['a string in a boolean', { type: 'boolean' }, 'yes', '"yes"'],
    ['a non-literal in a boolean', { type: 'boolean' }, expr('x'), 'x'],
    [
      'a value outside the options',
      { type: 'enum', options: ['a', 'b'] },
      'c',
      '"c"',
    ],
    [
      'an expression in an enum',
      { type: 'enum', options: ['a'] },
      expr('"a"'),
      '"a"',
    ],
    ['a string in an expression', { type: 'expression' }, 'x', '"x"'],
    ['a bare attribute in an expression', { type: 'expression' }, true, 'true'],
  ])('a mismatch: %s', (_, spec, value, text) => {
    expect(readField('p', spec, value)).toMatchObject({
      control: 'raw',
      mismatch: true,
      text,
    })
  })

  test('the fields are in the order of the spec', () => {
    const fields = readFields(
      {
        content: 'none',
        props: { b: { type: 'string' }, a: { type: 'boolean' } },
      },
      { a: true, other: 'x' }
    )
    expect(fields.map((field) => field.name)).toEqual(['b', 'a'])
  })
})

describe('commit a field', () => {
  test('a string is written as a string', () => {
    expect(commit({ type: 'string' }, 'a', { text: 'b' })).toEqual({
      kind: 'write',
      value: 'b',
    })
  })

  test('an empty string takes the attribute out', () => {
    expect(commit({ type: 'string' }, 'a', { text: '' })).toEqual({
      kind: 'write',
      value: null,
    })
  })

  test('a string of spaces is a value of a string', () => {
    expect(commit({ type: 'string' }, 'a', { text: ' ' })).toEqual({
      kind: 'write',
      value: ' ',
    })
    expect(
      commit({ type: 'string', required: true }, 'a', { text: '  ' })
    ).toEqual({ kind: 'write', value: '  ' })
  })

  test('spaces are nothing for a number or an expression', () => {
    expect(commit({ type: 'number' }, expr('1'), { text: ' ' })).toEqual({
      kind: 'write',
      value: null,
    })
    expect(commit({ type: 'expression' }, expr('a'), { text: ' ' })).toEqual({
      kind: 'write',
      value: null,
    })
  })

  test('an empty required string stays as an empty string', () => {
    expect(
      commit({ type: 'string', required: true }, 'a', { text: '' })
    ).toEqual({ kind: 'write', value: '' })
  })

  test('a number is written as an expression', () => {
    expect(commit({ type: 'number' }, undefined, { text: '3' })).toEqual({
      kind: 'write',
      value: expr('3'),
    })
    expect(commit({ type: 'number' }, undefined, { text: '03' })).toEqual({
      kind: 'write',
      value: expr('3'),
    })
  })

  test('an empty number takes the attribute out, unless it is required', () => {
    expect(commit({ type: 'number' }, expr('3'), { text: '' })).toEqual({
      kind: 'write',
      value: null,
    })
    expect(
      commit({ type: 'number', required: true }, expr('3'), { text: '' })
    ).toEqual({ kind: 'invalid', reason: 'required' })
  })

  test('a number that the browser cannot read is not valid', () => {
    expect(
      commit({ type: 'number' }, expr('3'), { text: '', badInput: true })
    ).toEqual({ kind: 'invalid', reason: 'expression' })
  })

  test('a number is checked as an expression', () => {
    expect(
      commit({ type: 'number' }, undefined, { text: '3' }, invalid)
    ).toEqual({ kind: 'invalid', reason: 'expression' })
  })

  test('a checkbox writes a bare attribute or takes it out', () => {
    expect(commit({ type: 'boolean' }, undefined, { checked: true })).toEqual({
      kind: 'write',
      value: true,
    })
    expect(commit({ type: 'boolean' }, true, { checked: false })).toEqual({
      kind: 'write',
      value: null,
    })
    expect(
      commit({ type: 'boolean' }, expr('true'), { checked: false })
    ).toEqual({ kind: 'write', value: null })
  })

  test('an enum writes a string, and the empty choice takes it out', () => {
    const spec: MdxPropSpec = { type: 'enum', options: ['a', 'b'] }
    expect(commit(spec, 'a', { text: 'b' })).toEqual({
      kind: 'write',
      value: 'b',
    })
    expect(commit(spec, 'a', { text: '' })).toEqual({
      kind: 'write',
      value: null,
    })
  })

  test('an expression is written in braces when it is valid', () => {
    expect(
      commit({ type: 'expression' }, undefined, { text: 'a + 1' })
    ).toEqual({ kind: 'write', value: expr('a + 1') })
    expect(
      commit({ type: 'expression' }, undefined, { text: 'a +' }, invalid)
    ).toEqual({ kind: 'invalid', reason: 'expression' })
  })

  test('an empty expression takes the attribute out, unless it is required', () => {
    expect(commit({ type: 'expression' }, expr('a'), { text: ' ' })).toEqual({
      kind: 'write',
      value: null,
    })
    expect(
      commit({ type: 'expression', required: true }, expr('a'), { text: '' })
    ).toEqual({ kind: 'invalid', reason: 'required' })
  })

  test('the same value is skipped', () => {
    expect(commit({ type: 'string' }, 'a', { text: 'a' })).toEqual({
      kind: 'skip',
    })
    expect(commit({ type: 'number' }, expr('3'), { text: '3' })).toEqual({
      kind: 'skip',
    })
    expect(commit({ type: 'boolean' }, undefined, { checked: false })).toEqual({
      kind: 'skip',
    })
    expect(commit({ type: 'string' }, undefined, { text: '' })).toEqual({
      kind: 'skip',
    })
  })

  describe('a mismatch field', () => {
    test('a literal that fits the type is written the way of the type', () => {
      expect(commit({ type: 'string' }, expr('a'), { text: '"b"' })).toEqual({
        kind: 'write',
        value: 'b',
      })
      expect(
        commit({ type: 'enum', options: ['a', 'b'] }, 'c', { text: '"b"' })
      ).toEqual({ kind: 'write', value: 'b' })
      expect(commit({ type: 'boolean' }, 'yes', { text: 'true' })).toEqual({
        kind: 'write',
        value: true,
      })
      expect(commit({ type: 'boolean' }, 'yes', { text: 'false' })).toEqual({
        kind: 'write',
        value: null,
      })
      expect(commit({ type: 'number' }, 'x', { text: '4' })).toEqual({
        kind: 'write',
        value: expr('4'),
      })
    })

    test('any other text is written as a checked expression', () => {
      expect(commit({ type: 'string' }, true, { text: 'f(x)' })).toEqual({
        kind: 'write',
        value: expr('f(x)'),
      })
      expect(
        commit({ type: 'enum', options: ['a'] }, 'c', { text: '"c"' }, invalid)
      ).toEqual({ kind: 'invalid', reason: 'expression' })
    })

    test('an empty mismatch field follows the rules of the type', () => {
      expect(commit({ type: 'string' }, true, { text: '' })).toEqual({
        kind: 'write',
        value: null,
      })
      expect(
        commit({ type: 'string', required: true }, true, { text: '' })
      ).toEqual({ kind: 'write', value: '' })
      expect(
        commit({ type: 'number', required: true }, 'x', { text: '' })
      ).toEqual({ kind: 'invalid', reason: 'required' })
    })

    test('the text it showed is skipped', () => {
      expect(commit({ type: 'string' }, expr('a'), { text: 'a' })).toEqual({
        kind: 'skip',
      })
    })
  })
})
