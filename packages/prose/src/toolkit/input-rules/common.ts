import type { Attrs } from '../../model'
import type { EditorState, Transaction } from '../../state'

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
export interface TransformText {
  state: EditorState
  text: string
  start: number
  end: number
}

/// @internal
export interface Options {
  getAttr?: (match: RegExpMatchArray) => Attrs
  updateCaptured?: (captured: Captured) => Partial<Captured>
  beforeDispatch?: (options: BeforeDispatch) => void
  /// Change the text before the regexp reads it, for example to hide a
  /// character that has a mark. `text` is the text before the caret, with the
  /// typed text at its end. It starts at `start` in the document, and `end` is
  /// the end of the range that the typed text replaces. The result must have
  /// the same length as `text`. The `match` of the other options comes from
  /// the result.
  transformText?: (options: TransformText) => string
}
