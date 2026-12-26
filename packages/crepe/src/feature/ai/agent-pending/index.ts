import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { $prose } from '@milkdown/kit/utils'

import type { CrepeLocale } from '../../../core/locale'
import type { AIAgentPendingConfig } from '../types'
import type { ResolvedAgentPendingConfig } from './view'

import { onCrepeLocale, useCrepeLocale } from '../../../core/slice'
import {
  aiIcon as defaultIcon,
  clearIcon as defaultDiscardIcon,
  visibilityIcon as defaultReviewIcon,
} from '../../../icons'
import { withMeta } from '../../../utils'
import { AgentPendingView } from './view'

const agentPendingKey = new PluginKey('CREPE_AI_AGENT_PENDING')

interface AgentPendingPluginOptions {
  config?: AIAgentPendingConfig
  /// The icon of the AI feature, `AIFeatureConfig.aiIcon`. The indicator
  /// shows it before its text when `config.icon` is not set.
  aiIcon?: string
}

function resolveAgentPendingConfig(
  options: AgentPendingPluginOptions,
  locale: CrepeLocale
): ResolvedAgentPendingConfig {
  const { config, aiIcon } = options
  return {
    label:
      config?.label ??
      ((count) =>
        count === 1
          ? locale['ai.pendingChange']
          : locale['ai.pendingChanges'].replace('{count}', String(count))),
    groupLabel: config?.groupLabel ?? locale['ai.pendingChangesGroup'],
    reviewLabel: config?.reviewLabel ?? locale['ai.review'],
    discardLabel: config?.discardLabel ?? locale['ai.discard'],
    icon: config?.icon ?? aiIcon ?? defaultIcon,
    reviewIcon: config?.reviewIcon ?? defaultReviewIcon,
    discardIcon: config?.discardIcon ?? defaultDiscardIcon,
  }
}

/// The indicator of the pending changes of the active agent session.
/// See `AgentPendingView`.
export function agentPendingPlugin(options: AgentPendingPluginOptions = {}) {
  const plugin = $prose((ctx) => {
    return new Plugin({
      key: agentPendingKey,
      view(view) {
        const panel = new AgentPendingView(
          ctx,
          view,
          resolveAgentPendingConfig(options, useCrepeLocale(ctx))
        )
        const offLocale = onCrepeLocale(ctx, (locale) => {
          panel.setLabels(resolveAgentPendingConfig(options, locale))
        })
        return {
          update: () => panel.update(),
          destroy: () => {
            offLocale()
            panel.destroy()
          },
        }
      },
    })
  })

  return withMeta(plugin, {
    displayName: 'Prose<aiAgentPending>',
    group: 'AI',
  })
}
