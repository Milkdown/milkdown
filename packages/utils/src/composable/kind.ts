import type { Meta, MilkdownPlugin } from '@milkdown/ctx'

/// The values that the composables of this package give to the `kind` of
/// the metadata of a plugin.
///
/// ```typescript
/// const commands = plugins.filter(
///   (plugin) => plugin.meta?.kind === PluginKind.Command
/// )
/// ```
///
/// The `kind` of a plugin is a string, so a plugin from another package
/// can have a kind that is not in this list.
export const PluginKind = {
  /// A slice, from `$ctx`.
  Ctx: 'Ctx',
  /// A command, from `$command`.
  Command: 'Command',
  /// An input rule, from `$inputRule`.
  InputRule: 'InputRule',
  /// A paste rule, from `$pasteRule`.
  PasteRule: 'PasteRule',
  /// A ProseMirror plugin, from `$prose`.
  Prose: 'Prose',
  /// A keymap, from `$shortcut`.
  Shortcut: 'Shortcut',
  /// A node, from `$node`, or the node of `$nodeSchema`.
  NodeSchema: 'NodeSchema',
  /// A mark, from `$mark`, or the mark of `$markSchema`.
  MarkSchema: 'MarkSchema',
  /// A node view, from `$view`.
  NodeView: 'NodeView',
  /// A mark view, from `$view`.
  MarkView: 'MarkView',
  /// The slice with the schema of a node, from `$nodeSchema`.
  NodeSchemaCtx: 'NodeSchemaCtx',
  /// The slice with the schema of a mark, from `$markSchema`.
  MarkSchemaCtx: 'MarkSchemaCtx',
  /// The slice with the attributes of a node or a mark, from `$nodeAttr`
  /// and `$markAttr`.
  Attr: 'Attr',
  /// A remark plugin, from `$remark`.
  Remark: 'Remark',
  /// The slice with the options of a remark plugin, from `$remark`.
  RemarkConfig: 'RemarkConfig',
  /// The keymap of `$useKeymap`.
  Keymap: 'Keymap',
  /// The slice with the keys of `$useKeymap`.
  KeymapCtx: 'KeymapCtx',
} as const

/// A value of `PluginKind`.
export type PluginKind = (typeof PluginKind)[keyof typeof PluginKind]

/// The name to show for a plugin, from the kind, the target and the label:
/// `Kind<target>|label`.
const nameOf = ({ kind, target, label }: Partial<Meta>) =>
  `${kind}${target === undefined ? '' : `<${target}>`}${
    label === undefined ? '' : `|${label}`
  }`

/// @internal
/// Give a plugin the metadata that its composable knows: the kind, and the
/// target when the composable has a key or an id. The code that owns the
/// plugin adds the package and the group with `withMeta`.
export function setKind<T extends MilkdownPlugin>(
  plugin: T,
  kind: PluginKind,
  target?: string
): T {
  const meta = target === undefined ? { kind } : { kind, target }
  plugin.meta = { displayName: nameOf(meta), ...meta }

  return plugin
}

/// Add metadata to a plugin. The plugin keeps the metadata that it already
/// has, such as the kind and the target that a composable gave.
///
/// ```typescript
/// const headingIdPlugin = $prose(() => new Plugin({}))
///
/// withMeta(headingIdPlugin, {
///   package: 'my-package',
///   group: 'Heading',
///   target: 'headingId',
/// })
/// // headingIdPlugin.meta.displayName === 'Prose<headingId>'
/// ```
///
/// Without a `displayName`, the name comes from the kind, the target and
/// the label. A plugin that no composable made has no kind, so it needs a
/// `displayName` or a `kind`.
export function withMeta<T extends MilkdownPlugin>(
  plugin: T,
  meta: Partial<Meta>
): T {
  const merged = { ...plugin.meta, ...meta }
  // Without a kind there is nothing to make a name from, so the plugin
  // keeps the name that it has.
  const displayName =
    meta.displayName ??
    (merged.kind === undefined ? merged.displayName : nameOf(merged))
  if (displayName === undefined)
    throw new Error(
      'A plugin that has no kind needs a displayName in its metadata.'
    )

  plugin.meta = { ...merged, displayName }

  return plugin
}
