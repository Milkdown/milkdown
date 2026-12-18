import { describe, expect, it } from 'vitest'

import type { MdxJsxAttributeNode } from '..'

import {
  attributesToProps,
  mergeProps,
  parseMdxLiteral,
  propsToAttributes,
} from '..'
import { cleanAttributes } from '../attributes'

const attributes: MdxJsxAttributeNode[] = [
  { type: 'mdxJsxAttribute', name: 'title', value: 'x' },
  { type: 'mdxJsxAttribute', name: 'open', value: null },
  {
    type: 'mdxJsxAttribute',
    name: 'count',
    value: { type: 'mdxJsxAttributeValueExpression', value: '3' },
  },
  { type: 'mdxJsxExpressionAttribute', value: '...rest' },
]

describe('mdx attributes', () => {
  it('gives the attributes as props', () => {
    expect(attributesToProps(attributes)).toEqual({
      props: { title: 'x', open: true, count: { expression: '3' } },
      spreads: ['...rest'],
    })
  })

  it('gives a prop with the name of an object member', () => {
    const { props } = attributesToProps([
      { type: 'mdxJsxAttribute', name: 'constructor', value: 'x' },
      { type: 'mdxJsxAttribute', name: '__proto__', value: 'y' },
    ])

    expect(Object.keys(props)).toEqual(['constructor', '__proto__'])
    expect(props.constructor).toBe('x')
  })

  it('makes attributes from props', () => {
    expect(
      propsToAttributes({ title: 'x', open: true, count: { expression: '3' } })
    ).toEqual(attributes.slice(0, 3))
  })

  it('changes the attributes that props name and keeps the order', () => {
    expect(
      mergeProps(attributes, { title: 'y', open: null, added: true })
    ).toEqual([
      { type: 'mdxJsxAttribute', name: 'title', value: 'y' },
      attributes[2],
      attributes[3],
      { type: 'mdxJsxAttribute', name: 'added', value: null },
    ])
  })

  it('drops a later attribute of a name that changes', () => {
    const twice: MdxJsxAttributeNode[] = [
      { type: 'mdxJsxAttribute', name: 'a', value: '1' },
      { type: 'mdxJsxAttribute', name: 'a', value: '2' },
    ]

    expect(mergeProps(twice, { a: '3' })).toEqual([
      { type: 'mdxJsxAttribute', name: 'a', value: '3' },
    ])
  })

  it('keeps only the source of what the parser gives', () => {
    const parsed = [
      {
        type: 'mdxJsxAttribute',
        name: 'count',
        value: {
          type: 'mdxJsxAttributeValueExpression',
          value: '3',
          data: { estree: {} },
        },
        position: {},
      },
      { type: 'mdxJsxExpressionAttribute', value: '...rest', data: {} },
      { type: 'unknown' },
      null,
    ]

    expect(cleanAttributes(parsed)).toEqual([attributes[2], attributes[3]])
    expect(cleanAttributes('no')).toEqual([])
  })

  it.each([
    ['3', 3],
    [' -1.5e3 ', -1500],
    ['1.', 1],
    ['.5', 0.5],
    ['+2.25', 2.25],
    ['1e2', 100],
    ['.', undefined],
    ['1.2.3', undefined],
    ['1e', undefined],
    ['true', true],
    ['false', false],
    ['null', null],
    ['"a"', 'a'],
    ["'a\\'b'", "a'b"],
    ['"a\\nb"', 'a\nb'],
    ['a', undefined],
    ['1 + 1', undefined],
    ['"a" + "b"', undefined],
    ['"a\\u0041"', undefined],
    ['[1]', undefined],
    ['', undefined],
  ])('reads the literal %s', (source, value) => {
    expect(parseMdxLiteral(source)).toBe(value)
  })

  it('reads a long run of digits that is not a number in linear time', () => {
    const start = performance.now()
    expect(parseMdxLiteral(`${'9'.repeat(200_000)}x`)).toBeUndefined()
    expect(performance.now() - start).toBeLessThan(1000)
  })
})
