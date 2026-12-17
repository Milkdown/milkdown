import type { Ctx, MilkdownPlugin } from '@milkdown/kit/ctx'

import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { $prose } from '@milkdown/kit/utils'

import type { MdxPropsPanelConfig } from './component'
import type { TargetState } from './target'

import { withMeta } from '../../../utils'
import { applyTargetState, initialTargetState } from './target'
import { MdxPropsPanelView } from './view'

export type { MdxPropsPanelConfig } from './component'

const key = new PluginKey<TargetState>('CREPE_MDX_PROPS_PANEL')

/// The panel for the props of a JSX element. It shows next to the element
/// that the selection is on, when its component has props. `getConfig`
/// gives the config, with the ctx of the editor to read the locale from.
export function mdxPropsPanel(
  getConfig: (ctx: Ctx) => MdxPropsPanelConfig
): MilkdownPlugin {
  const plugin = $prose((ctx) => {
    // The view of this editor, for the keys of the editor to reach.
    let panel: MdxPropsPanelView | null = null
    return new Plugin<TargetState>({
      key,
      state: {
        init: (_, state) => initialTargetState(state),
        apply: (tr, prev, _, state) => applyTargetState(tr, prev, state),
      },
      view: (view) => {
        panel = new MdxPropsPanelView(ctx, view, key, () => getConfig(ctx))
        const current = panel
        return {
          update: current.update,
          destroy: () => {
            current.destroy()
            if (panel === current) panel = null
          },
        }
      },
      props: {
        handleKeyDown: (_, event) => {
          if (event.key !== 'Escape' || !panel?.open) return false
          panel.close()
          return true
        },
      },
    })
  })

  return withMeta(plugin, {
    displayName: 'Prose<mdxPropsPanel>',
    group: 'Mdx',
  })
}
