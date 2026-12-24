import { describe, expect, it } from 'vitest'

import { joinTouching } from '../toolkit/diff'

describe('joinTouching', () => {
  it('joins the ranges that touch in both docs', () => {
    const ranges = [
      { fromA: 0, toA: 10, fromB: 0, toB: 0 },
      { fromA: 10, toA: 10, fromB: 0, toB: 10 },
      { fromA: 10, toA: 10, fromB: 10, toB: 17 },
      { fromA: 20, toA: 22, fromB: 27, toB: 27 },
    ]
    expect(joinTouching(ranges)).toEqual([
      { fromA: 0, toA: 10, fromB: 0, toB: 17 },
      { fromA: 20, toA: 22, fromB: 27, toB: 27 },
    ])
  })

  it('keeps ranges that touch in one doc only', () => {
    const ranges = [
      { fromA: 0, toA: 3, fromB: 0, toB: 3 },
      { fromA: 3, toA: 5, fromB: 4, toB: 6 },
    ]
    expect(joinTouching(ranges)).toEqual(ranges)
  })

  it('does not change the input', () => {
    const first = { fromA: 0, toA: 1, fromB: 0, toB: 1 }
    const result = joinTouching([first, { fromA: 1, toA: 2, fromB: 1, toB: 2 }])
    expect(result).toEqual([{ fromA: 0, toA: 2, fromB: 0, toB: 2 }])
    expect(first).toEqual({ fromA: 0, toA: 1, fromB: 0, toB: 1 })
    expect(joinTouching([])).toEqual([])
  })
})
