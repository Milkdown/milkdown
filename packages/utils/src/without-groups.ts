import type { MilkdownPlugin } from '@milkdown/ctx'

/// Take the plugins of some groups out of a list of plugins.
///
/// A preset gives every plugin of one node or mark the same `meta.group`:
/// the schema, the attributes, the input rules, the commands and the
/// keymap. So this leaves a node out of a preset in one step:
///
/// ```typescript
/// Editor.make().use(withoutGroups(commonmark, 'Image', 'Hr'))
/// ```
///
/// It throws when no plugin in the list has one of the groups, so a
/// misspelled group does not pass unnoticed.
///
/// The plugins that are left have to work without the ones taken out. A
/// preset says which of its groups can be left out. Markdown can still
/// have the syntax of a node that is left out, see
/// `remarkUnsupportedPlugin` of the commonmark preset.
export function withoutGroups(
  plugins: readonly MilkdownPlugin[],
  ...groups: string[]
): MilkdownPlugin[] {
  const found = new Set(plugins.map((plugin) => plugin.meta?.group))
  const missing = groups.filter((group) => !found.has(group))
  if (missing.length)
    throw new Error(
      `No plugin has the group ${missing.map((x) => `"${x}"`).join(', ')}.`
    )

  const omitted = new Set<string | undefined>(groups)
  return plugins.filter((plugin) => !omitted.has(plugin.meta?.group))
}
