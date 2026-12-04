import type { MilkdownPlugin } from '@milkdown/ctx'

import { emphasisKeymap, inlineCodeKeymap, strongKeymap } from '../mark'
import {
  blockquoteKeymap,
  bulletListKeymap,
  codeBlockKeymap,
  hardbreakKeymap,
  headingKeymap,
  listItemKeymap,
  orderedListKeymap,
  paragraphKeymap,
} from '../node'

/// The keymaps of the preset. The keys run the commands in `commands`.
export const keymap: MilkdownPlugin[] = [
  blockquoteKeymap,
  codeBlockKeymap,
  hardbreakKeymap,
  headingKeymap,
  listItemKeymap,
  orderedListKeymap,
  bulletListKeymap,
  paragraphKeymap,

  emphasisKeymap,
  inlineCodeKeymap,
  strongKeymap,
].flat()
