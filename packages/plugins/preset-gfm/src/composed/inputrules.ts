import type { MilkdownPlugin } from '@milkdown/ctx'

import { strikethroughInputRule } from '../mark'
import {
  footnoteDefinitionInputRule,
  footnoteReferenceInputRule,
  insertTableInputRule,
  wrapInTaskListInputRule,
} from '../node'

/// The input rules for nodes: one makes a table, one turns a list item
/// into a task, and two make a footnote reference and its definition.
export const inputRules: MilkdownPlugin[] = [
  insertTableInputRule,
  wrapInTaskListInputRule,
  footnoteDefinitionInputRule,
  footnoteReferenceInputRule,
]

/// The input rules that make a mark.
export const markInputRules: MilkdownPlugin[] = [strikethroughInputRule]
