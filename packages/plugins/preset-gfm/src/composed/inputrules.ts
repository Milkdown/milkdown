import type { MilkdownPlugin } from '@milkdown/ctx'

import { strikethroughInputRule } from '../mark'
import { insertTableInputRule, wrapInTaskListInputRule } from '../node'

/// The input rules for nodes: one makes a table, and one turns a list
/// item into a task.
export const inputRules: MilkdownPlugin[] = [
  insertTableInputRule,
  wrapInTaskListInputRule,
]

/// The input rules that make a mark.
export const markInputRules: MilkdownPlugin[] = [strikethroughInputRule]
