/// The metadata of the plugin.
export interface Meta {
  /// The name to show for the plugin.
  displayName: string

  /// The description of the plugin
  description?: string

  /// The package that the plugin belongs to. A plugin from a composable
  /// has no package until the code that owns the plugin gives one.
  package?: string

  /// The group of the plugin. The internal plugins have the group `System`.
  /// A preset gives the plugins of one node or mark the same group, such as
  /// `Image`, so the group tells which plugins to take out with the node.
  group?: string

  /// What the plugin is, such as `NodeSchema`, `Command` or `Keymap`. The
  /// composables of `@milkdown/utils` set it. Another package can use its
  /// own values.
  kind?: string

  /// What the plugin is for, such as `heading` in `NodeSchema<heading>`.
  /// For a node or a mark, it is the name of the type in the schema. For a
  /// command or a slice, it is the name of the key.
  target?: string

  /// A name that tells apart the plugins that have the same `kind` and the
  /// same `target`.
  label?: string

  /// Any additional metadata
  additional?: Record<string, any>
}
