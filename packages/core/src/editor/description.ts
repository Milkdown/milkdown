import type { Meta } from '@milkdown/ctx'

/// A plugin of the editor in a description: the metadata of the plugin
/// without the fields that are only for the code that made it.
export type DescribedPlugin = Pick<
  Meta,
  | 'displayName'
  | 'description'
  | 'package'
  | 'group'
  | 'kind'
  | 'target'
  | 'label'
>

/// What an editor has, from `editor.describe()`. It has only names, so it
/// can go through `JSON.stringify`.
///
/// Use it to tell a tool or an agent what this editor can do. For example,
/// an editor that has no `table` in `nodes` cannot take a table.
export interface EditorDescription {
  /// The names of the node types of the schema.
  nodes: string[]
  /// The names of the mark types of the schema.
  marks: string[]
  /// The keys of the commands that the editor has. A command can need a
  /// payload, and the description does not say which one.
  commands: string[]
  /// The plugins of the editor that have metadata: first the plugins of
  /// the editor itself, then the plugins that were used. The plugins of
  /// one node or one mark have the same `group`.
  plugins: DescribedPlugin[]
}

/// @internal
export const describePlugin = (meta: Meta): DescribedPlugin => {
  const {
    displayName,
    description,
    package: pkg,
    group,
    kind,
    target,
    label,
  } = meta
  const all = {
    displayName,
    description,
    package: pkg,
    group,
    kind,
    target,
    label,
  }

  return Object.fromEntries(
    Object.entries(all).filter(([, value]) => value !== undefined)
  ) as DescribedPlugin
}
