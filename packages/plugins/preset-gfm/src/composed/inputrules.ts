import type { MilkdownPlugin } from '@milkdown/ctx'

import { strikethroughInputRule } from '../mark'
import { insertTableInputRule, wrapInTaskListInputRule } from '../node'

/// The input rules that make a node.
export const inputRules: MilkdownPlugin[] = [
  insertTableInputRule,
  wrapInTaskListInputRule,
]

/// The input rules that make a mark.
export const markInputRules: MilkdownPlugin[] = [strikethroughInputRule]
