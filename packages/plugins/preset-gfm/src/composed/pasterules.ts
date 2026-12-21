import type { MilkdownPlugin } from '@milkdown/ctx'

import { footnotePasteRule, tablePasteRule } from '../node'

/// The paste rules of the preset.
export const pasteRules: MilkdownPlugin[] = [tablePasteRule, footnotePasteRule]
