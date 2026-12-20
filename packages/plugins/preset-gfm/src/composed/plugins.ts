import type { MilkdownPlugin } from '@milkdown/ctx'

import {
  autoInsertSpanPlugin,
  footnotePlugin,
  keepTableAlignPlugin,
  remarkGFMPlugin,
  tableEditingPlugin,
} from '../plugin'

/// The remark plugins of the preset. The parser and the serializer need
/// them to read and write the markdown that the nodes in `schema` stand
/// for.
export const remarkPlugins: readonly MilkdownPlugin[] = [remarkGFMPlugin].flat()

/// The ProseMirror plugins of the preset. They change how the editor
/// behaves, and markdown reads and writes the same without them.
///
/// `keepTableAlignPlugin` and `tableEditingPlugin` change the document on
/// their own, after a change of the user: the first keeps the alignment
/// of a column the same in every row, and the second repairs a table with
/// rows of different lengths. Leave them out when every change to the
/// document has to come from the user.
export const prosePlugins: readonly MilkdownPlugin[] = [
  keepTableAlignPlugin,
  autoInsertSpanPlugin,
  tableEditingPlugin,
  footnotePlugin,
].flat()

/// Every plugin of the preset that is not a node, a mark, an input rule,
/// a paste rule, a command or a keymap: `remarkPlugins` and
/// `prosePlugins`.
export const plugins: MilkdownPlugin[] = [prosePlugins, remarkPlugins].flat()
