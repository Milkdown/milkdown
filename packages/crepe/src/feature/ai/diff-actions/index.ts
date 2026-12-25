import type { DiffAction } from '@milkdown/kit/plugin/diff'

import { commandsCtx } from '@milkdown/kit/core'
import { acceptAllDiffsCmd, diffPluginKey } from '@milkdown/kit/plugin/diff'
import { Plugin, PluginKey } from '@milkdown/kit/prose/state'
import { $prose } from '@milkdown/kit/utils'

import type { CrepeLocale } from '../../../core/locale'
import type { AIDiffActionsConfig } from '../types'

import { onCrepeLocale, useCrepeLocale } from '../../../core/slice'
import {
  clearIcon as defaultRejectIcon,
  confirmIcon as defaultAcceptIcon,
  enterKeyIcon as defaultEnterKeyIcon,
  retryIcon as defaultRetryIcon,
} from '../../../icons'
import { withMeta } from '../../../utils'
import {
  DiffActionsPanelView,
  type DiffOwner,
  type ResolvedDiffActionsConfig,
} from './view'

/// The state of the plugin counts the starts of a diff review, so that
/// the panel sees a new review that takes the place of an active one.
const diffActionsPanelKey = new PluginKey<number>('CREPE_AI_DIFF_ACTIONS_PANEL')

function detectModSymbol(): string {
  if (typeof navigator === 'undefined') return '⌘'
  // `userAgentData.platform` is the modern accessor; fall back to the
  // legacy `platform` / `userAgent` strings for older browsers and
  // jsdom-based test environments.
  const ua = navigator as unknown as {
    userAgentData?: { platform?: string }
    platform?: string
    userAgent?: string
  }
  const platform =
    ua.userAgentData?.platform ?? ua.platform ?? ua.userAgent ?? ''
  return /mac|iphone|ipad|ipod/i.test(platform) ? '⌘' : 'Ctrl'
}

/// Detected per renderer process. Override via
/// `AIDiffActionsConfig.modSymbol` when the UI should diverge from the
/// runtime platform (e.g. always render `⌘` in a macOS-themed product).
export const DEFAULT_DIFF_ACTIONS_MOD_SYMBOL = detectModSymbol()

interface DiffActionsPluginOptions {
  config?: AIDiffActionsConfig
  /// The enter-key icon is owned by the top-level `AIFeatureConfig` so a
  /// single override applies to both the instruction tooltip and this
  /// panel's shortcut chip.
  enterKeyIcon?: string
}

function resolveDiffActionsConfig(
  options: DiffActionsPluginOptions,
  locale: CrepeLocale
): ResolvedDiffActionsConfig {
  const { config, enterKeyIcon } = options
  return {
    retryLabel: config?.retryLabel ?? locale['ai.retry'],
    rejectAllLabel: config?.rejectAllLabel ?? locale['ai.rejectAll'],
    acceptAllLabel: config?.acceptAllLabel ?? locale['ai.acceptAll'],
    retryIcon: config?.retryIcon ?? defaultRetryIcon,
    rejectIcon: config?.rejectIcon ?? defaultRejectIcon,
    acceptIcon: config?.acceptIcon ?? defaultAcceptIcon,
    enterKeyIcon: enterKeyIcon ?? defaultEnterKeyIcon,
    modSymbol: config?.modSymbol ?? DEFAULT_DIFF_ACTIONS_MOD_SYMBOL,
  }
}

export function diffActionsPanelPlugin(options: DiffActionsPluginOptions = {}) {
  const plugin = $prose((ctx) => {
    // One owner per editor, for the panel and for Mod-Enter.
    const owner: DiffOwner = { current: null }
    return new Plugin<number>({
      key: diffActionsPanelKey,
      state: {
        init: () => 0,
        apply: (tr, starts) => {
          const action = tr.getMeta(diffPluginKey) as DiffAction | undefined
          return action?.type === 'start' ? starts + 1 : starts
        },
      },
      view(view) {
        const panel = new DiffActionsPanelView(
          ctx,
          view,
          resolveDiffActionsConfig(options, useCrepeLocale(ctx)),
          owner,
          (view) => diffActionsPanelKey.getState(view.state) ?? 0
        )
        const offLocale = onCrepeLocale(ctx, (locale) => {
          panel.setLabels(resolveDiffActionsConfig(options, locale))
        })
        return {
          update: (view) => panel.update(view),
          destroy: () => {
            offLocale()
            panel.destroy()
          },
        }
      },
      props: {
        handleKeyDown(view, event) {
          if (event.key !== 'Enter') return false
          if (!(event.metaKey || event.ctrlKey)) return false
          if (!diffPluginKey.getState(view.state)?.active) return false
          // Only intercept Mod-Enter for diffs this AI session or the
          // active agent session started. Manual `startDiffReviewCmd`
          // flows shouldn't have their key bindings mutated just because
          // the AI feature is loaded. The panel sets the owner.
          if (!owner.current) return false
          // A read-only view does not take a change of the review.
          if (!view.editable) return false
          event.preventDefault()
          const commands = ctx.get(commandsCtx)
          commands.call(acceptAllDiffsCmd.key)
          return true
        },
      },
    })
  })

  return withMeta(plugin, {
    displayName: 'Prose<aiDiffActionsPanel>',
    group: 'AI',
  })
}
