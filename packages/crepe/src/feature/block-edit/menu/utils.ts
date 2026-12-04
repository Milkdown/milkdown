import type { Ctx } from '@milkdown/kit/ctx'

import type { MenuItemGroup } from '../../../utils/group-builder'

export type SlashMenuItem = {
  label: string
  icon: string
}

/// What a slash menu shows. A [renderer](#slashmenurenderer) gets a new
/// state every time it changes.
export interface SlashMenuState {
  /// Whether the menu is open.
  show: boolean
  /// The text typed after the `/`. The groups are filtered by it already.
  /// It is empty while the menu is closed.
  filter: string
  /// The groups of items to show, in order. Every item has its `index` in
  /// the flat list of items, and every group the `range` of its items.
  groups: MenuItemGroup<SlashMenuItem>[]
  /// The number of items in all groups.
  size: number
}

/// What Crepe gives to the host that renders the slash menu.
export interface SlashMenuRenderContext {
  /// The ctx of the editor.
  ctx: Ctx
  /// The element to render the menu into. Crepe places it at the caret,
  /// shows it and hides it.
  container: HTMLElement
  /// Run an item, as a click on it does, and close the menu.
  run: (item: MenuItemGroup<SlashMenuItem>['items'][number]) => void
  /// Close the menu.
  hide: () => void
}

/// A slash menu that the host renders.
export interface SlashMenuRenderer {
  /// Called with the first state, and again when the state changes. The
  /// keys are the host's to handle while `show` is true: the editor has
  /// the focus, so listen on the window in the capture phase.
  update: (state: SlashMenuState) => void
  /// Called when the editor is destroyed.
  destroy: () => void
}
