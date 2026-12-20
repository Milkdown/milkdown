import type { MilkdownPlugin } from '@milkdown/ctx'

import { strikethroughKeymap } from '../mark'
import { footnoteKeymap, tableKeymap } from '../node'

/// The keymaps of the preset. The keys run the commands in `commands`.
export const keymap: MilkdownPlugin[] = [
  strikethroughKeymap,
  tableKeymap,
  footnoteKeymap,
].flat()
