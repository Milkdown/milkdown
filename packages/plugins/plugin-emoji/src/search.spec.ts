import { expect, test } from 'vitest'

import { searchEmoji } from '.'

const names = (keyword: string) => searchEmoji(keyword).map(({ name }) => name)

test('puts the best names first', () => {
  const found = names('heart')
  expect(found[0]).toBe('heart')

  const inName = found.findIndex((name) => !name.startsWith('heart'))
  expect(found.slice(0, inName)).toContain('heart_eyes')
  expect(found.slice(inName)).toContain('broken_heart')
  expect(found.slice(inName).every((name) => !name.startsWith('heart'))).toBe(
    true
  )
})

test('finds an emoji by a tag, after the names', () => {
  expect(searchEmoji('happy')).toContainEqual({ emoji: '😄', name: 'smile' })

  const found = names('smile')
  expect(found[0]).toBe('smile')
  // `grinning` has the tag `smile`.
  expect(found.indexOf('grinning')).toBeGreaterThan(
    found.indexOf('sweat_smile')
  )
})

test('gives the name that fits, and each emoji once', () => {
  expect(searchEmoji('thumbsup')).toEqual([{ emoji: '👍', name: 'thumbsup' }])
  expect(searchEmoji('+1')[0]).toEqual({ emoji: '👍', name: '+1' })

  const found = searchEmoji('sm').map(({ emoji }) => emoji)
  expect(new Set(found).size).toBe(found.length)
})

test('ignores the case', () => {
  expect(searchEmoji('SMILE')).toEqual(searchEmoji('smile'))
})

test.each(['', ' ', 'zzzz'])('finds nothing for %j', (keyword) => {
  expect(searchEmoji(keyword)).toEqual([])
})
