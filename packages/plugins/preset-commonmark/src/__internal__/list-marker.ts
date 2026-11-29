import type { Ctx } from '@milkdown/ctx'

import { remarkStringifyOptionsCtx } from '@milkdown/core'

/// The marker of a bullet list in markdown.
export type BulletMarker = '-' | '*' | '+'

/// The character after the number of an ordered list item in markdown.
export type OrderedDelimiter = '.' | ')'

export const isBulletMarker = (marker: unknown): marker is BulletMarker =>
  marker === '-' || marker === '*' || marker === '+'

export const isOrderedDelimiter = (
  delimiter: unknown
): delimiter is OrderedDelimiter => delimiter === '.' || delimiter === ')'

/// The marker that the serializer writes for a bullet list that has none.
/// A list that was written with this marker needs no marker of its own,
/// and it has none, so a list reads back the way it was written.
export const defaultBullet = (ctx: Ctx): BulletMarker => {
  const { bullet } = ctx.get(remarkStringifyOptionsCtx)
  return isBulletMarker(bullet) ? bullet : '*'
}

/// The delimiter that the serializer writes for an ordered list that has
/// none.
export const defaultDelimiter = (ctx: Ctx): OrderedDelimiter => {
  const { bulletOrdered } = ctx.get(remarkStringifyOptionsCtx)
  return isOrderedDelimiter(bulletOrdered) ? bulletOrdered : '.'
}
