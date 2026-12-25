import type { Ctx } from '@milkdown/kit/ctx'

import { tooltipFactory } from '@milkdown/kit/plugin/tooltip'
import { $ctx } from '@milkdown/kit/utils'

import type { CrepeLocale } from '../../../core/locale'
import type { AIFeatureConfig } from '../types'
import type { AIInstructionTooltipChrome } from './component'

import { onCrepeLocale, useCrepeLocale } from '../../../core/slice'
import {
  aiIcon as defaultAiIcon,
  chevronLeftIcon as defaultChevronLeftIcon,
  chevronRightIcon as defaultChevronRightIcon,
  enterKeyIcon as defaultEnterKeyIcon,
  sendIcon as defaultSendIcon,
  sendPromptIcon as defaultSendPromptIcon,
} from '../../../icons'
import { withMeta } from '../../../utils'
import { AISuggestionsBuilder, applyDefaultSuggestions } from './suggestions'
import {
  AIInstructionTooltipView,
  type AIInstructionTooltipViewConfig,
} from './view'

export interface AIInstructionTooltipAPI {
  show: (from: number, to: number) => void
}

const defaultAPI: AIInstructionTooltipAPI = {
  show: () => {},
}

/// Holds the imperative handle to the instruction palette. The tooltip view
/// installs the real `show` on mount; until then the default is a no-op.
/// Read it with `useAIInstructionTooltipAPI`.
export const aiInstructionTooltipAPI = $ctx(
  { ...defaultAPI },
  'aiInstructionTooltipAPI'
)

withMeta(aiInstructionTooltipAPI, {
  displayName: 'Ctx<aiInstructionTooltipAPI>',
  group: 'AI',
})

/// Open the AI instruction palette over a document range, the same as a
/// click on the Crepe toolbar button. Read the range from the selection
/// at click time, not at the time the toolbar is built. In a read-only
/// editor the call does nothing.
///
/// Throws if the AI feature is disabled, so gate the call on
/// `useCrepeFeatures(ctx).get().includes(CrepeFeature.AI)`.
///
/// ```ts
/// import { useAIInstructionTooltipAPI } from '@milkdown/crepe/feature/ai'
/// crepe.editor.action((ctx) => {
///   const { from, to } = ctx.get(editorViewCtx).state.selection
///   useAIInstructionTooltipAPI(ctx).show(from, to)
/// })
/// ```
export function useAIInstructionTooltipAPI(ctx: Ctx) {
  // The string form replaces `aiInstructionTooltipAPI.key`. See the note
  // in `useAIProviderConfig`.
  return ctx.get<AIInstructionTooltipAPI, 'aiInstructionTooltipAPI'>(
    'aiInstructionTooltipAPI'
  )
}

export const aiInstructionTooltip = tooltipFactory('CREPE_AI_INSTRUCTION')

withMeta(aiInstructionTooltip[0], {
  displayName: 'Ctx<aiInstructionTooltipSpec>',
  group: 'AI',
})

withMeta(aiInstructionTooltip[1], {
  displayName: 'Prose<aiInstructionTooltip>',
  group: 'AI',
})

function resolveChrome(
  config: AIFeatureConfig | undefined,
  locale: CrepeLocale
): AIInstructionTooltipChrome {
  return {
    aiIcon: config?.aiIcon ?? defaultAiIcon,
    sendIcon: config?.sendIcon ?? defaultSendIcon,
    sendPromptIcon: config?.sendPromptIcon ?? defaultSendPromptIcon,
    enterKeyIcon: config?.enterKeyIcon ?? defaultEnterKeyIcon,
    chevronLeftIcon: config?.chevronLeftIcon ?? defaultChevronLeftIcon,
    chevronRightIcon: config?.chevronRightIcon ?? defaultChevronRightIcon,
    suggestionsHeaderLabel:
      config?.suggestionsHeaderLabel ?? locale['ai.suggestionsHeader'],
    sendAsPromptHeaderLabel:
      config?.sendAsPromptHeaderLabel ?? locale['ai.sendAsPromptHeader'],
    sendAsPromptLabel: config?.sendAsPromptLabel ?? locale['ai.sendAsPrompt'],
    submitButtonLabel: config?.submitButtonLabel ?? locale['ai.submit'],
    listboxLabel: config?.listboxLabel ?? locale['ai.listbox'],
  }
}

function resolveSuggestions(
  config: AIFeatureConfig | undefined,
  locale: CrepeLocale
) {
  const builder = new AISuggestionsBuilder()
  applyDefaultSuggestions(builder, locale)
  config?.buildAISuggestions?.(builder)
  return builder.build()
}

function resolveViewConfig(
  config: AIFeatureConfig | undefined,
  locale: CrepeLocale
): AIInstructionTooltipViewConfig {
  return {
    placeholder:
      config?.instructionPlaceholder ?? locale['ai.instructionPlaceholder'],
    chrome: resolveChrome(config, locale),
    suggestions: resolveSuggestions(config, locale),
  }
}

export function configureAIInstructionTooltip(config?: AIFeatureConfig) {
  return (ctx: Ctx) => {
    let tooltipView: AIInstructionTooltipView | null = null

    ctx.update(aiInstructionTooltipAPI.key, (api) => ({
      ...api,
      show: (from, to) => {
        tooltipView?.show(from, to)
      },
    }))

    ctx.set(aiInstructionTooltip.key, {
      view: (view) => {
        const created = new AIInstructionTooltipView(
          ctx,
          view,
          resolveViewConfig(config, useCrepeLocale(ctx))
        )
        tooltipView = created
        const offLocale = onCrepeLocale(ctx, (locale) => {
          // `buildAISuggestions` runs again, on suggestions that are
          // worded by the new locale.
          const texts = resolveViewConfig(config, locale)
          // The callback of the host can set the locale again. The
          // palette has the texts of that one then, and keeps them.
          if (useCrepeLocale(ctx) === locale) created.setTexts(texts)
        })
        return {
          update: created.update,
          destroy: () => {
            offLocale()
            created.destroy()
          },
        }
      },
    })
  }
}
