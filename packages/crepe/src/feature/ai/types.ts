import type { Ctx } from '@milkdown/kit/ctx'
import type { MilkdownError } from '@milkdown/kit/exception'
import type { AgentConfig } from '@milkdown/kit/plugin/agent'
import type {
  StreamingConfig,
  StreamingMode,
} from '@milkdown/kit/plugin/streaming'

import type { AISuggestionsBuilder } from './instruction-tooltip/suggestions'

export type {
  AISubmenuBuilder,
  AISubmenuDef,
  AISuggestionItem,
  AISuggestionsBuilder,
} from './instruction-tooltip/suggestions'

/// Why a running AI session was aborted before its normal end:
/// - `'user'`: `abortAICmd` aborted it, for example with Esc or from host
///   code.
/// - `'readonly'`: the editor became read-only while the session ran.
/// - `'stream'`: something else ended the stream of the session while the
///   provider still ran: host code, for example with `endStreamingCmd`, or
///   a remote change that conflicts with the output.
export type AIAbortReason = 'user' | 'readonly' | 'stream'

export interface AIPromptContext {
  document: string
  selection: string
  instruction: string
}

/// An async generator that yields markdown tokens from an LLM or
/// similar source. Called by `runAICmd` with the assembled prompt
/// context and an abort signal.
export type AIProvider = (
  context: AIPromptContext,
  signal: AbortSignal
) => AsyncIterable<string>

/// Diff-related config options passed through to the diff plugin and component.
export interface AIDiffConfig {
  acceptLabel?: string
  rejectLabel?: string
  customBlockTypes?: string[]
  ignoreAttrs?: Record<string, string[]>
}

/// Customize the inline streaming indicator pill shown while AI runs.
export interface AIStreamingIndicatorConfig {
  /// Fallback active-form label when the current session has none set
  /// (i.e., `runAICmd` was called without a `label`).
  /// Defaults to the `ai.generating` text of the locale, `'Generating'`.
  fallbackLabel?: string

  /// Hint text shown after the label, suggesting how to cancel.
  /// Defaults to the `ai.cancelHint` text of the locale, `'Esc to cancel'`.
  cancelHint?: string
}

/// Customize the floating diff actions panel (Retry / Reject all / Accept all).
///
/// Note: the enter-key icon used in the Accept-all shortcut chip is
/// shared with the instruction tooltip and overridden via the top-level
/// `AIFeatureConfig.enterKeyIcon`.
export interface AIDiffActionsConfig {
  /// Defaults to the `ai.retry` text of the locale, `'Retry'`.
  retryLabel?: string

  /// Defaults to the `ai.rejectAll` text of the locale, `'Reject all'`.
  rejectAllLabel?: string

  /// Defaults to the `ai.acceptAll` text of the locale, `'Accept all'`.
  acceptAllLabel?: string

  /// Icon for the Retry button. Default: refresh icon.
  retryIcon?: string

  /// Icon for the Reject all button. Default: 'X' icon.
  rejectIcon?: string

  /// Icon for the Accept all button. Default: checkmark icon.
  acceptIcon?: string

  /// Modifier key glyph shown alongside the enter-key icon. Set to
  /// 'Ctrl' on non-Mac platforms if you need to disambiguate.
  /// @default DEFAULT_DIFF_ACTIONS_MOD_SYMBOL
  modSymbol?: string
}

/// Customize the indicator of the pending changes of an agent session.
/// The indicator shows while the active agent session of the editor, in
/// the `'review'` mode, has pending changes, and no diff review and no
/// streaming is active.
export interface AIAgentPendingConfig {
  /// The text that tells the number of pending changes. `count` is at
  /// least 1. Defaults to the `ai.pendingChange` text of the locale,
  /// `'1 pending change'`, for one change, and to the
  /// `ai.pendingChanges` text, `'{count} pending changes'`, for more.
  label?: (count: number) => string

  /// The accessible name of the indicator, for a screen reader.
  /// Defaults to the `ai.pendingChangesGroup` text of the locale,
  /// `'Pending changes of the agent'`.
  groupLabel?: string

  /// Defaults to the `ai.review` text of the locale, `'Review'`. The
  /// Review button is hidden while the editor is read-only.
  reviewLabel?: string

  /// Defaults to the `ai.discard` text of the locale, `'Discard'`.
  discardLabel?: string

  /// Icon before the text. Default: `AIFeatureConfig.aiIcon`, or the AI
  /// icon.
  icon?: string

  /// Icon for the Review button. Default: eye icon.
  reviewIcon?: string

  /// Icon for the Discard button. Default: 'X' icon.
  discardIcon?: string
}

/// Configuration for `CrepeFeature.AI`.
export interface AIFeatureConfig {
  /// Async generator that yields markdown tokens. Required for
  /// `runAICmd`; without it the command returns false. The diff and
  /// streaming plugins load either way, so the feature can be enabled
  /// without a provider for diff-only or manual-streaming use cases.
  provider?: AIProvider

  /// Optional. Assemble the context passed to `provider`.
  /// Defaults to serializing the document (+ selection if any) as markdown.
  buildContext?: (ctx: Ctx, instruction: string) => AIPromptContext

  /// How `runAICmd` changes the document. Default `'review'`.
  ///
  /// - `'review'`: the output does not change the document. It shows as
  ///   changes that the user can accept or reject after the output is
  ///   complete.
  /// - `'direct'`: the output goes into the document while it streams.
  mode?: StreamingMode

  /// Pass-through config for the diff plugin.
  diff?: AIDiffConfig

  /// Pass-through config for the streaming plugin. This type excludes
  /// `mode`, because `AIFeatureConfig.mode` controls it at the AI layer.
  streaming?: Partial<Omit<StreamingConfig, 'mode'>>

  /// Called when an error occurs during AI processing.
  /// Receives a `MilkdownError` with code `aiProviderError` or
  /// `aiBuildContextError`.
  /// The call comes after the failed session is cleaned up: the session
  /// is cleared, and the stream of the session is aborted and its
  /// document restored. The handler can start a new run.
  onError?: (error: MilkdownError) => void

  /// Called once each time a running AI session is aborted before its
  /// normal end. `reason` tells why. The call comes after the abort is
  /// complete: the session is cleared, the stream of the session is not
  /// active, and the document is restored or keeps the partial output, as
  /// the `keep` option of the abort says. An abort for `'readonly'`
  /// restores the document.
  ///
  /// These guarantees are for the stream of the AI session only. When
  /// host code ends that stream, for example with `endStreamingCmd`,
  /// while the provider still runs, the session ends too. The provider
  /// gets the abort signal, and then `onAbort` gets `'stream'`, after the
  /// command of the host is complete. The output of the stream stays. A
  /// stream that host code starts after it is not touched by the AI
  /// session.
  ///
  /// It is not called at the normal end of a run, for a provider error
  /// (see `onError`), when the editor is destroyed, for a stream that
  /// host code starts with the streaming plugin, or for an abort when no
  /// session runs. It has no default.
  ///
  /// The callback does not get the instruction. To run the request again
  /// after a `'readonly'` abort, keep the instruction in your code, and
  /// call `runAICmd` when the editor is editable again. While the editor
  /// is read-only, `runAICmd` returns false.
  onAbort?: (reason: AIAbortReason) => void

  /// Custom icon for both the toolbar AI entry point and the prefix slot
  /// inside the instruction input. The toolbar feature can override this
  /// for just the toolbar button via `ToolbarFeatureConfig.aiIcon`.
  aiIcon?: string

  /// Placeholder text for the AI instruction input on the main view.
  /// Defaults to the `ai.instructionPlaceholder` text of the locale.
  instructionPlaceholder?: string

  /// Label for the suggestions section header.
  /// Defaults to the `ai.suggestionsHeader` text of the locale, `'SUGGESTIONS'`.
  suggestionsHeaderLabel?: string

  /// Label for the free-text prompt section header.
  /// Defaults to the `ai.sendAsPromptHeader` text of the locale, `'SEND AS PROMPT'`.
  sendAsPromptHeaderLabel?: string

  /// Prefix text for the free-text prompt entry, before the quoted input.
  /// Defaults to the `ai.sendAsPrompt` text of the locale, `'Ask AI:'`.
  sendAsPromptLabel?: string

  /// Accessible name for the round submit button in the input pill.
  /// Surfaced as `aria-label` so screen readers don't announce the
  /// icon-only button as "unlabeled".
  /// Defaults to the `ai.submit` text of the locale, `'Send prompt'`.
  submitButtonLabel?: string

  /// Accessible name announced for the suggestion list (`role="listbox"`)
  /// inside the palette. Localize alongside the other strings.
  /// Defaults to the `ai.listbox` text of the locale, `'AI suggestions'`.
  listboxLabel?: string

  /// Icon for the round submit button in the input pill.
  /// Default: an upward arrow.
  sendIcon?: string

  /// Icon shown next to the "Ask AI: …" entry. Default: paper-plane.
  sendPromptIcon?: string

  /// Icon used in the keyboard shortcut chip on the prompt entry.
  /// Default: enter-key arrow.
  enterKeyIcon?: string

  /// Icon for the back arrow at the top of a submenu. Default: chevron-left.
  chevronLeftIcon?: string

  /// Icon shown on the right of submenu entries. Default: chevron-right.
  chevronRightIcon?: string

  /// Customize the suggestion list. The builder is pre-populated with the
  /// built-in suggestions; the callback can add, remove, or replace any
  /// item or submenu. To start from scratch, call `builder.clear()` first.
  /// The built-in suggestions are worded by the locale of the editor. The
  /// callback runs when the palette is made, and again each time the
  /// locale is set, so it must give the same list for the same locale.
  /// It must not call `setLocale`, and an error that it throws there is
  /// logged: the palette keeps the list that it had.
  buildAISuggestions?: (builder: AISuggestionsBuilder) => void

  /// Customize the inline streaming indicator pill shown while AI runs.
  streamingIndicator?: AIStreamingIndicatorConfig

  /// Customize the floating diff actions panel (Retry / Reject all /
  /// Accept all) of the diff review of the output.
  diffActions?: AIDiffActionsConfig

  /// Pass-through config for the agent plugin (`agentConfig` of
  /// `@milkdown/kit/plugin/agent`). By default `ignoreAttrs` is the
  /// value of `diff.ignoreAttrs`, so that the agent and the diff review
  /// see the same changes.
  agent?: AgentConfig

  /// Customize the indicator of the pending changes of an agent session.
  /// Set it to `false` to hide the indicator, for example when your app
  /// shows the pending changes in its own UI.
  agentPending?: AIAgentPendingConfig | false
}

/// Options passed to `runAICmd`.
export interface RunAIOptions {
  /// The user instruction to send to the AI provider.
  instruction: string

  /// Optional active-form label shown in the streaming indicator
  /// (e.g., "Improving writing", "Translating"). When omitted, falls
  /// back to `streamingIndicator.fallbackLabel` (default `'Generating'`).
  label?: string
}
