import { describe, expect, it } from 'vitest'

import { isRemovalOnly } from './registry'

describe('isRemovalOnly', () => {
  const [a, b, c, d] = [{}, {}, {}, {}]

  it('is true for the same items', () => {
    expect(isRemovalOnly([a, b, c], [a, b, c])).toBe(true)
    expect(isRemovalOnly([], [])).toBe(true)
  })

  it('is true when items are taken out', () => {
    expect(isRemovalOnly([a, b, c], [a, c])).toBe(true)
    expect(isRemovalOnly([a, b, c], [c])).toBe(true)
    expect(isRemovalOnly([a, b, c], [])).toBe(true)
  })

  it('is false when an item is added', () => {
    expect(isRemovalOnly([a, b], [a, b, c])).toBe(false)
    expect(isRemovalOnly([a, b], [d, a, b])).toBe(false)
    expect(isRemovalOnly([], [a])).toBe(false)
  })

  it('is false when the order changes', () => {
    expect(isRemovalOnly([a, b, c], [b, a, c])).toBe(false)
    expect(isRemovalOnly([a, b, c], [c, a])).toBe(false)
  })

  it('is false when an item is put in the place of another', () => {
    expect(isRemovalOnly([a, b, c], [a, d, c])).toBe(false)
  })

  it('counts an item that is there two times', () => {
    expect(isRemovalOnly([a, a], [a])).toBe(true)
    expect(isRemovalOnly([a], [a, a])).toBe(false)
  })
})
