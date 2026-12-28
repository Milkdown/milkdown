import {
  diffComponent,
  diffComponentConfig,
} from '@milkdown/kit/component/diff'
import { agent, agentConfig } from '@milkdown/kit/plugin/agent'
import { diff, diffConfig } from '@milkdown/kit/plugin/diff'
import { streaming, streamingConfig } from '@milkdown/kit/plugin/streaming'

import type { CrepeLocale } from '../../core/locale'
import type { DefineFeature } from '../shared'
import type { AIFeatureConfig } from './types'

import {
  crepeFeatureConfig,
  onCrepeLocale,
  useCrepeLocale,
} from '../../core/slice'
import { CrepeFeature } from '../index'
import { agentPendingPlugin } from './agent-pending'
import {
  aiProviderConfig,
  aiSessionCtx,
  abortAICmd,
  runAICmd,
} from './commands'
import { diffActionsPanelPlugin } from './diff-actions'
import { aiDiffOwnerCtx } from './diff-actions/owner'
import {
  aiInstructionTooltip,
  aiInstructionTooltipAPI,
  configureAIInstructionTooltip,
} from './instruction-tooltip'
import { streamingIndicatorPlugin } from './streaming-indicator'

/// Default node types in Crepe that use custom node views.
const CREPE_CUSTOM_BLOCK_TYPES = [
  'table',
  'image-block',
  'code_block',
  'frontmatter',
]

/// Default attrs to ignore in Crepe's diff, streaming and agent features: the
/// id of a heading, and the marker of a list, which is only how the list
/// is written in markdown.
const CREPE_IGNORE_ATTRS: Record<string, string[]> = {
  heading: ['id'],
  bullet_list: ['marker'],
  ordered_list: ['delimiter'],
}

/// A copy of `CREPE_IGNORE_ATTRS` with its own arrays. Each slice of each
/// editor gets its own copy, so that a change of one does not reach the
/// others.
function crepeIgnoreAttrs(): Record<string, string[]> {
  return Object.fromEntries(
    Object.entries(CREPE_IGNORE_ATTRS).map(([type, attrs]) => [
      type,
      [...attrs],
    ])
  )
}

export type {
  AIAbortReason,
  AIAgentPendingConfig,
  AIDiffActionsConfig,
  AIFeatureConfig,
  AIPromptContext,
  AIProvider,
  AIStreamingIndicatorConfig,
  AISubmenuBuilder,
  AISubmenuDef,
  AISuggestionItem,
  AISuggestionsBuilder,
} from './types'
export type { AIProviderConfigValue } from './commands'
export { runAICmd, abortAICmd, useAIProviderConfig } from './commands'
export { defaultBuildContext } from './context'
export type { AIInstructionTooltipAPI } from './instruction-tooltip'
export { useAIInstructionTooltipAPI } from './instruction-tooltip'
// The SVG Crepe's own AI button falls back to, so a replacement toolbar can
// match it. `AIFeatureConfig.aiIcon` overrides it for the built-in button.
export { aiIcon as defaultAIIcon } from '../../icons'

export const ai: DefineFeature<AIFeatureConfig> = (editor, config) => {
  const diffCfg = config?.diff ?? {}
  const streamingCfg = config?.streaming ?? {}
  const agentCfg = config?.agent ?? {}

  editor
    .config(crepeFeatureConfig(CrepeFeature.AI))
    // -- Diff plugin + component --
    .config((ctx) => {
      const {
        ignoreAttrs,
        isRemoteTransaction,
        onReviewInvalidated,
        ...componentConfig
      } = diffCfg
      ctx.update(diffConfig.key, (prev) => ({
        ...prev,
        ignoreAttrs: ignoreAttrs ?? crepeIgnoreAttrs(),
        isRemoteTransaction: isRemoteTransaction ?? prev.isRemoteTransaction,
        onReviewInvalidated: onReviewInvalidated ?? prev.onReviewInvalidated,
      }))
      const texts = (locale: CrepeLocale) => ({
        acceptLabel: componentConfig.acceptLabel ?? locale['ai.accept'],
        rejectLabel: componentConfig.rejectLabel ?? locale['ai.reject'],
      })
      ctx.update(diffComponentConfig.key, (prev) => ({
        ...prev,
        customBlockTypes:
          componentConfig.customBlockTypes ?? CREPE_CUSTOM_BLOCK_TYPES,
        ...componentConfig,
        ...texts(useCrepeLocale(ctx)),
      }))
      onCrepeLocale(ctx, (locale) => {
        ctx.update(diffComponentConfig.key, (prev) => ({
          ...prev,
          ...texts(locale),
        }))
      })
    })
    .use(diff)
    .use(diffComponent)
    // -- Streaming plugin --
    .config((ctx) => {
      ctx.update(streamingConfig.key, (prev) => ({
        ...prev,
        ...streamingCfg,
        ignoreAttrs: streamingCfg.ignoreAttrs ?? crepeIgnoreAttrs(),
        // `diffReviewOnEnd` reaches the streaming plugin, so an
        // `endStreamingCmd` call outside `runAICmd` respects it too. An
        // override happens only on an explicit user value. Otherwise the
        // streaming plugin keeps its own default, which a test and a
        // manual streaming session both rely on.
        ...(config?.diffReviewOnEnd !== undefined
          ? { diffReviewOnEnd: config.diffReviewOnEnd }
          : {}),
      }))
    })
    .use(streaming)
    // -- Agent plugin --
    // The host creates the session with `createAgentSession`. The agent
    // ignores the same attrs as the diff review of its changes.
    .config((ctx) => {
      ctx.update(agentConfig.key, (prev) => ({
        ...prev,
        ...agentCfg,
        ignoreAttrs:
          agentCfg.ignoreAttrs ?? diffCfg.ignoreAttrs ?? crepeIgnoreAttrs(),
      }))
    })
    .use(agent)
    // -- AI orchestration --
    .config((ctx) => {
      ctx.update(aiProviderConfig.key, (prev) => ({
        ...prev,
        ...(config?.provider !== undefined
          ? { provider: config.provider }
          : {}),
        ...(config?.buildContext !== undefined
          ? { buildContext: config.buildContext }
          : {}),
        diffReviewOnEnd: config?.diffReviewOnEnd ?? prev.diffReviewOnEnd,
        ...(config?.onError !== undefined ? { onError: config.onError } : {}),
        ...(config?.onAbort !== undefined ? { onAbort: config.onAbort } : {}),
        ...(config?.aiIcon !== undefined ? { aiIcon: config.aiIcon } : {}),
      }))
    })
    .use(aiProviderConfig)
    .use(aiSessionCtx)
    .use(runAICmd)
    .use(abortAICmd)
    .config(configureAIInstructionTooltip(config))
    .use(aiInstructionTooltipAPI)
    .use(aiInstructionTooltip)
    .use(streamingIndicatorPlugin({ config: config?.streamingIndicator }))
    // -- Diff actions panel --
    .use(aiDiffOwnerCtx)
    .use(
      diffActionsPanelPlugin({
        config: config?.diffActions,
        enterKeyIcon: config?.enterKeyIcon,
      })
    )

  // -- Agent pending indicator --
  if (config?.agentPending !== false)
    editor.use(
      agentPendingPlugin({
        config: config?.agentPending,
        aiIcon: config?.aiIcon,
      })
    )
}
