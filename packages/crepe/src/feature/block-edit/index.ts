import type { SlashProviderOptions } from '@milkdown/kit/plugin/slash'

import { block, type BlockProviderOptions } from '@milkdown/kit/plugin/block'

import type { DeepPartial } from '../../utils'
import type { GroupBuilder } from '../../utils/group-builder'
import type { DefineFeature } from '../shared'
import type {
  SlashMenuItem,
  SlashMenuRenderContext,
  SlashMenuRenderer,
} from './menu/utils'

import { crepeFeatureConfig } from '../../core/slice'
import { CrepeFeature } from '../index'
import { configureBlockHandle } from './handle'
import { configureMenu, menu, menuAPI } from './menu'

interface BlockEditConfig {
  handleAddIcon: string
  handleDragIcon: string
  /// The accessible name of the button that adds a block, for
  /// localization. Defaults to `'Add block'`. The drag handle is not a
  /// button and takes no name.
  handleAddLabel: string
  /// Keep the block handle in a read-only editor, to drag a block out of
  /// it. The button that adds a block is hidden there. `false` by default.
  handleInReadonly: boolean
  buildMenu: (builder: GroupBuilder<SlashMenuItem>) => void
  /// Render the slash menu with the UI of the host, in place of the menu
  /// of Crepe. Crepe still decides when the menu opens, where it is, and
  /// which items it has, with `buildMenu` and the groups below applied.
  /// The host draws the items and handles the keys.
  renderMenu: (context: SlashMenuRenderContext) => SlashMenuRenderer

  blockHandle: Pick<
    BlockProviderOptions,
    | 'shouldShow'
    | 'getOffset'
    | 'getPosition'
    | 'getPlacement'
    | 'middleware'
    | 'floatingUIOptions'
    | 'root'
  >

  slashMenu: Pick<
    SlashProviderOptions,
    'root' | 'offset' | 'middleware' | 'floatingUIOptions'
  >

  textGroup: {
    label: string
    text: {
      label: string
      icon: string
    } | null
    h1: {
      label: string
      icon: string
    } | null
    h2: {
      label: string
      icon: string
    } | null
    h3: {
      label: string
      icon: string
    } | null
    h4: {
      label: string
      icon: string
    } | null
    h5: {
      label: string
      icon: string
    } | null
    h6: {
      label: string
      icon: string
    } | null
    quote: {
      label: string
      icon: string
    } | null
    divider: {
      label: string
      icon: string
    } | null
  } | null

  listGroup: {
    label: string
    bulletList: {
      label: string
      icon: string
    } | null
    orderedList: {
      label: string
      icon: string
    } | null
    taskList: {
      label: string
      icon: string
    } | null
  } | null

  advancedGroup: {
    label: string
    image: {
      label: string
      icon: string
    } | null
    codeBlock: {
      label: string
      icon: string
    } | null
    table: {
      label: string
      icon: string
    } | null
    math: {
      label: string
      icon: string
    } | null
    /// The item that adds a mermaid diagram. It is there when the
    /// mermaid feature is on.
    diagram: {
      label: string
      icon: string
    } | null
    /// The item that adds a frontmatter at the start of the document. It
    /// is there when the frontmatter feature is on and the document has
    /// no frontmatter yet.
    frontmatter: {
      label: string
      icon: string
    } | null
  } | null

  /// The group of the MDX components. It is there when the MDX feature is
  /// on and it has components. It has an item for each component, with
  /// the `label` and the `icon` of the component, or its name and a
  /// default icon. Set it to `null` to hide the group.
  componentGroup: {
    label: string
  } | null
}

export type BlockEditFeatureConfig = DeepPartial<BlockEditConfig>

export type {
  SlashMenuItem,
  SlashMenuRenderContext,
  SlashMenuRenderer,
  SlashMenuState,
} from './menu/utils'

export const blockEdit: DefineFeature<BlockEditFeatureConfig> = (
  editor,
  config
) => {
  editor
    .config(crepeFeatureConfig(CrepeFeature.BlockEdit))
    .config((ctx) => configureBlockHandle(ctx, config))
    .config((ctx) => configureMenu(ctx, config))
    .use(menuAPI)
    .use(block)
    .use(menu)
}
