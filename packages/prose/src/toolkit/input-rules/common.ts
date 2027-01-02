import type { Attrs } from '../../model'
import type { Transaction } from '../../state'

/// @internal
export interface Captured {
  group: string | undefined
  fullMatch: string
  start: number
  end: number
}

/// @internal
export interface BeforeDispatch {
  match: string[]
  start: number
  end: number
  tr: Transaction
}

/// @internal
export interface Options {
  getAttr?: (match: RegExpMatchArray) => Attrs
  updateCaptured?: (captured: Captured) => Partial<Captured>
  beforeDispatch?: (options: BeforeDispatch) => void
  /// Set this when the regexp reads a backslash as an escape. A backslash in
  /// inline code is literal, so the regexp gets a backtick in its place. The
  /// `match` that the other options get contains that backtick too.
  literalCodeBackslash?: boolean
}
