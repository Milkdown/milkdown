import { describe, expect, it } from 'vitest'

import { defaultOrderedListMarkers, formatOrderedLabel } from '../ordered-label'

describe('formatOrderedLabel', () => {
  it('cycles decimal, lower-alpha and lower-roman by depth', () => {
    expect(formatOrderedLabel('3.', 1)).toBe('3.')
    expect(formatOrderedLabel('3.', 2)).toBe('c.')
    expect(formatOrderedLabel('3.', 3)).toBe('iii.')
    expect(formatOrderedLabel('3.', 4)).toBe('3.')
  })

  it('uses the given marker styles', () => {
    const markers = ['upper-alpha', 'upper-roman'] as const
    expect(formatOrderedLabel('4.', 1, markers)).toBe('D.')
    expect(formatOrderedLabel('4.', 2, markers)).toBe('IV.')
    expect(formatOrderedLabel('4.', 2, ['decimal'])).toBe('4.')
  })

  it('continues letters past z', () => {
    expect(formatOrderedLabel('26.', 2)).toBe('z.')
    expect(formatOrderedLabel('27.', 2)).toBe('aa.')
    expect(formatOrderedLabel('52.', 2)).toBe('az.')
    expect(formatOrderedLabel('53.', 2)).toBe('ba.')
  })

  it('formats roman numerals', () => {
    expect(formatOrderedLabel('9.', 3)).toBe('ix.')
    expect(formatOrderedLabel('14.', 3)).toBe('xiv.')
    expect(formatOrderedLabel('1994.', 3)).toBe('mcmxciv.')
  })

  it('keeps numbers that a style cannot show', () => {
    expect(formatOrderedLabel('0.', 2)).toBe('0.')
    expect(formatOrderedLabel('0.', 3)).toBe('0.')
    expect(formatOrderedLabel('4000.', 3)).toBe('4000.')
  })

  it('returns a label without a number unchanged', () => {
    expect(formatOrderedLabel('•', 2)).toBe('•')
    expect(formatOrderedLabel('3.', 2, [])).toBe('3.')
  })

  it('keeps labels with numbers past the safe integer range', () => {
    const huge = `${'9'.repeat(310)}.`
    expect(formatOrderedLabel(huge, 2)).toBe(huge)
    expect(formatOrderedLabel(huge, 3)).toBe(huge)
    expect(formatOrderedLabel('9007199254740993.', 2)).toBe('9007199254740993.')
  })

  it('freezes the default markers', () => {
    expect(Object.isFrozen(defaultOrderedListMarkers)).toBe(true)
  })

  it('handles long labels that do not end after the number in linear time', () => {
    const label = `${'1'.repeat(100_000)}\nrest`
    const start = performance.now()
    expect(formatOrderedLabel(label, 2)).toBe(label)
    expect(performance.now() - start).toBeLessThan(100)
  })

  it('keeps the suffix after the number', () => {
    expect(formatOrderedLabel('3)', 2)).toBe('c)')
    expect(formatOrderedLabel('3.\nnext', 3)).toBe('iii.\nnext')
  })
})
