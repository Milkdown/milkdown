import { describe, expect, test } from 'vitest'

import { scrollStep } from './drag'

// An area that scrolls, from 0 to 300px of the viewport, with 1000px of
// content.
function area(scrollTop: number) {
  const element = document.createElement('div')
  document.body.append(element)
  Object.defineProperties(element, {
    scrollTop: { value: scrollTop },
    scrollHeight: { value: 1000 },
    clientHeight: { value: 300 },
  })
  element.getBoundingClientRect = () =>
    ({ top: 0, bottom: 300, left: 0, right: 400 }) as DOMRect
  return element
}

describe('scrollStep', () => {
  test('scrolls at the edges while the rows go out of view', () => {
    const rows = { top: -200, bottom: 600 }
    expect(scrollStep(area(100), 290, rows)).toBeGreaterThan(0)
    expect(scrollStep(area(100), 10, rows)).toBeLessThan(0)
    expect(scrollStep(area(100), 150, rows)).toBe(0)
    // The area cannot scroll more.
    expect(scrollStep(area(0), 10, rows)).toBe(0)
    expect(scrollStep(area(700), 290, rows)).toBe(0)
  })

  test('stops when the first or the last row is in view', () => {
    // The last row is in view: no scroll down.
    expect(scrollStep(area(100), 290, { top: -200, bottom: 280 })).toBe(0)
    expect(scrollStep(area(100), 10, { top: -200, bottom: 280 })).toBeLessThan(
      0
    )
    // The first row is in view: no scroll up.
    expect(scrollStep(area(100), 10, { top: 20, bottom: 600 })).toBe(0)
    expect(
      scrollStep(area(100), 290, { top: 20, bottom: 600 })
    ).toBeGreaterThan(0)
  })
})
