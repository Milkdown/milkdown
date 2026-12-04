/// The metadata of the plugin.
export interface Meta {
  /// The name of the plugin
  displayName: string

  /// The description of the plugin
  description?: string

  /// The package that the plugin belongs to
  package: string

  /// The group of the plugin. The internal plugins have the group `System`.
  /// A preset gives the plugins of one node or mark the same group, such as
  /// `Image`, so the group tells which plugins to take out with the node.
  group?: string

  /// Any additional metadata
  additional?: Record<string, any>
}
