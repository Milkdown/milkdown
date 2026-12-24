import type { MilkdownPlugin } from '@milkdown/ctx'

import {
  blockContainerTypes,
  codeLineEndPlugin,
  hardbreakClearMarkPlugin,
  hardbreakFilterNodes,
  hardbreakFilterPlugin,
  headingBreakPlugin,
  inlineNodesCursorPlugin,
  remarkAddOrderInListPlugin,
  remarkHtmlTransformer,
  remarkInlineLinkPlugin,
  remarkLineBreak,
  remarkMarker,
  remarkPreserveEmptyLinePlugin,
  syncHeadingIdPlugin,
  syncListOrderPlugin,
} from '../plugin'

/// The remark plugins of the preset, and the slices they read. The parser
/// and the serializer need them to read and write the markdown that the
/// nodes in `schema` stand for.
export const remarkPlugins: readonly MilkdownPlugin[] = [
  blockContainerTypes,
  remarkAddOrderInListPlugin,
  remarkInlineLinkPlugin,
  remarkLineBreak,
  remarkHtmlTransformer,
  remarkMarker,
  remarkPreserveEmptyLinePlugin,
].flat()

/// The ProseMirror plugins of the preset, and the slices they read. They
/// change how the editor behaves, and markdown reads and writes the same
/// without them.
///
/// Five of them change the document on their own, after a change of the
/// user or when the editor is created: `codeLineEndPlugin`,
/// `hardbreakClearMarkPlugin`, `headingBreakPlugin`, `syncHeadingIdPlugin`
/// and `syncListOrderPlugin`. Leave them out when every change to the
/// document has to come from the user:
///
/// ```typescript
/// const quiet = new Set<MilkdownPlugin>(
///   [
///     codeLineEndPlugin,
///     hardbreakClearMarkPlugin,
///     headingBreakPlugin,
///     syncHeadingIdPlugin,
///     syncListOrderPlugin,
///   ].flat()
/// )
/// editor.use(prosePlugins.filter((plugin) => !quiet.has(plugin)))
/// ```
///
/// The list is readonly, as `remarkPlugins` is. Make a new list with
/// `filter` or a spread to change what an editor gets.
export const prosePlugins: readonly MilkdownPlugin[] = [
  codeLineEndPlugin,

  hardbreakClearMarkPlugin,
  hardbreakFilterNodes,
  hardbreakFilterPlugin,
  headingBreakPlugin,

  inlineNodesCursorPlugin,

  syncHeadingIdPlugin,
  syncListOrderPlugin,
].flat()

/// Every plugin of the preset that is not a node, a mark, an input rule,
/// a command or a keymap: `remarkPlugins` and `prosePlugins`.
export const plugins: MilkdownPlugin[] = [prosePlugins, remarkPlugins].flat()
