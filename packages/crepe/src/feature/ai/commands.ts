import type { Ctx, MilkdownPlugin } from '@milkdown/kit/ctx'
import type { MilkdownError } from '@milkdown/kit/exception'

import { commandsCtx, editorViewCtx } from '@milkdown/kit/core'
import { createSlice } from '@milkdown/kit/ctx'
import { aiBuildContextError, aiProviderError } from '@milkdown/kit/exception'
import { clearDiffReviewCmd, diffPluginKey } from '@milkdown/kit/plugin/diff'
import {
  abortStreamingCmd,
  endStreamingCmd,
  pushChunkCmd,
  startStreamingCmd,
  streamingPluginKey,
} from '@milkdown/kit/plugin/streaming'
import { $command, $ctx, type $Ctx } from '@milkdown/kit/utils'

import type {
  AIAbortReason,
  AIProvider,
  AIPromptContext,
  RunAIOptions,
} from './types'

import { withMeta } from '../../utils'
import { defaultBuildContext } from './context'

// ---------------------------------------------------------------------------
// Context slices
// ---------------------------------------------------------------------------

/// The resolved AI configuration held by the `aiProviderConfig` slice.
/// Read it with `useAIProviderConfig`.
///
/// ⚠️ In BYOK deployments `provider` is a closure over the user's API key,
/// so don't log or serialize this object wholesale.
export interface AIProviderConfigValue {
  provider: AIProvider | undefined
  buildContext: ((ctx: Ctx, instruction: string) => AIPromptContext) | undefined
  diffReviewOnEnd: boolean
  onError: (error: MilkdownError) => void
  onAbort: ((reason: AIAbortReason) => void) | undefined
  aiIcon: string | undefined
}

/// Holds the user-supplied provider and prompt builder. Populated by
/// the AI feature's setup function from `AIFeatureConfig`. `aiIcon`
/// lives here too so that other features (notably the toolbar) can pick
/// up the AI feature's icon override at render time.
export const aiProviderConfig = $ctx<AIProviderConfigValue, 'aiProviderConfig'>(
  {
    provider: undefined,
    buildContext: undefined,
    diffReviewOnEnd: true,
    onError: (error: MilkdownError) => {
      console.error(`[milkdown/ai] [${error.code}]`, error)
    },
    onAbort: undefined,
    aiIcon: undefined,
  },
  'aiProviderConfig'
)

/// Read the AI configuration. The most useful field is `provider`, which
/// stays `undefined` until the host configures one. A custom toolbar
/// hides its AI entry while the field is unset, because the palette
/// would open and every action would be rejected. A read-only editor
/// also rejects every action, so a toolbar that is shown in a read-only
/// editor also hides its entry while `view.editable` is `false`. A dry
/// run of `runAICmd` reports both conditions. The dry run needs an
/// `instruction`, and it is also false while an AI session, a stream or
/// a diff review is active.
///
/// Throws if the AI feature is disabled, so gate the call on
/// `useCrepeFeatures(ctx).get().includes(CrepeFeature.AI)`.
///
/// ```ts
/// import { useAIProviderConfig } from '@milkdown/crepe/feature/ai'
/// const hasProvider = crepe.editor.action(
///   (ctx) => !!useAIProviderConfig(ctx).provider
/// )
/// ```
export function useAIProviderConfig(ctx: Ctx) {
  // String slice, not `aiProviderConfig.key`: every package entry is
  // bundled on its own, so a host importing `Crepe` from the root and this
  // helper from `./feature/ai` holds two distinct slice objects. Name-based
  // lookup is the only one that survives that. Same reasoning as
  // `useCrepe` in `core/slice.ts`.
  return ctx.get<AIProviderConfigValue, 'aiProviderConfig'>('aiProviderConfig')
}

interface AISession {
  abortController: AbortController | null
  label: string
  streamOwnedByAI: boolean
  lastInstruction: string
  lastLabel: string | undefined
  lastFrom: number
  lastTo: number
  diffOwnedByAI: boolean
}

const aiSessionSlice = createSlice<AISession, 'aiSession'>(
  {
    abortController: null,
    label: '',
    streamOwnedByAI: false,
    lastInstruction: '',
    lastLabel: undefined,
    lastFrom: -1,
    lastTo: -1,
    diffOwnedByAI: false,
  },
  'aiSession'
)

/// Holds the AbortController and active-form label for the current AI
/// session (null/empty when idle). `label` is shown in the streaming
/// indicator. `lastInstruction`, `lastLabel`, `lastFrom`, `lastTo` are
/// kept after the session ends so the diff-actions Retry button can
/// re-run the same prompt on the same text range. `diffOwnedByAI` is
/// turned on right before `endStreamingCmd` activates diff review, and
/// turned off when the diff panel sees the review start, where it takes
/// the owner of the review, or the diff close. A diff review
/// that `startDiffReviewCmd` starts by hand then inherits no Retry
/// affordance from the previous AI session. `streamOwnedByAI` is turned
/// on when the session starts its stream, and turned off when that
/// stream stops. When host code ends the AI stream while the provider
/// runs, the session ends too, and a stream that host code starts after
/// it is left alone.
///
/// The slice is the owner of the active session, so its cleanup aborts
/// the session when the editor is destroyed or the AI feature is
/// removed. The `AbortSignal` of the provider then is aborted too, and
/// `runProvider` reads no ctx after the slice is gone.
export const aiSessionCtx: $Ctx<AISession, 'aiSession'> = Object.assign(
  ((ctx) => {
    ctx.inject(aiSessionSlice)
    return () => () => {
      ctx.get(aiSessionSlice).abortController?.abort()
      ctx.remove(aiSessionSlice)
    }
  }) satisfies MilkdownPlugin,
  { key: aiSessionSlice }
)

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function emitAIError(ctx: Ctx, error: MilkdownError): void {
  const config = ctx.get(aiProviderConfig.key)
  try {
    config.onError(error)
  } catch (handlerError) {
    console.error('[milkdown/ai] onError handler failed:', handlerError)
  }
}

function emitAIAbort(ctx: Ctx, reason: AIAbortReason): void {
  const { onAbort } = ctx.get(aiProviderConfig.key)
  if (!onAbort) return
  try {
    onAbort(reason)
  } catch (handlerError) {
    console.error('[milkdown/ai] onAbort handler failed:', handlerError)
  }
}

/// Abort the stream of the AI session. Call `abortStreamingCmd` only
/// while the streaming plugin stays active and the stream belongs to the
/// AI session. The stream can finish or fail before the abort, and host
/// code can start its own stream after it ends the AI stream.
function abortOwnedStream(
  ctx: Ctx,
  ownsStream: boolean,
  options: { keep?: boolean } | undefined
): void {
  if (!ownsStream) return
  const { state } = ctx.get(editorViewCtx)
  if (!streamingPluginKey.getState(state)?.active) return
  ctx.get(commandsCtx).call(abortStreamingCmd.key, options)
}

/// Abort the running AI session: clear the session, abort the stream of
/// the session while it is active, and signal the provider to stop. Then
/// tell the host with `onAbort`, after the abort is complete. Returns
/// false, and calls nothing, when no AI session runs.
function abortSession(
  ctx: Ctx,
  options: { keep?: boolean } | undefined,
  reason: AIAbortReason
): boolean {
  const { abortController, streamOwnedByAI } = ctx.get(aiSessionCtx.key)
  if (!abortController) return false

  // Abort listeners of the provider run synchronously. Clear the session
  // first, so that a listener that calls `abortAICmd` finds no session
  // and one session gives one `onAbort`. Abort the stream before the
  // signal, so that a stream that a listener starts is not aborted.
  // The provider gets the signal also when the stream abort throws, for
  // example in a custom `insertStrategy` or in a host listener.
  clearActiveSession(ctx)
  try {
    abortOwnedStream(ctx, streamOwnedByAI, options)
  } finally {
    abortController.abort()
  }
  emitAIAbort(ctx, reason)
  return true
}

/// Abort the running AI session because the editor became read-only.
/// The document goes back to its state before the session. `onAbort`
/// gets `'readonly'`. Returns false when no AI session runs.
export function abortAIForReadonly(ctx: Ctx): boolean {
  return abortSession(ctx, { keep: false }, 'readonly')
}

/// Record that the stream of the AI session stopped. The streaming
/// indicator calls this when the streaming plugin becomes inactive. The
/// session clears itself before it ends or aborts its own stream, so a
/// session that still owns the stream here lost it to host code. That
/// session ends: the provider gets the abort signal, so that it stops
/// its request, and then `onAbort` gets `'stream'`. The session is
/// cleared at once, so that an abort listener that calls `abortAICmd`
/// finds no session.
export function releaseAIStream(ctx: Ctx): void {
  const current = ctx.get(aiSessionCtx.key)
  if (!current.streamOwnedByAI) return
  const { abortController } = current
  if (!abortController) {
    // The start dispatch of `runAICmd` is in progress. The command sees
    // the flag and returns false.
    ctx.set(aiSessionCtx.key, { ...current, streamOwnedByAI: false })
    return
  }
  clearActiveSession(ctx)
  // The command of the host that ended the stream can still run, for
  // example `endStreamingCmd` before its diff handoff. Signal after that
  // command, so that an abort listener or `onAbort` that calls
  // `runAICmd` sees the review and does not start a run that the review
  // then blocks. Do nothing after a destroy, when the slices are gone.
  queueMicrotask(() => {
    abortController.abort()
    if (!ctx.isInjected(aiProviderConfig.key)) return
    emitAIAbort(ctx, 'stream')
  })
}

/// Return true while the session of `abortController` is the active
/// session. An abort clears the session, and a new run can replace it.
/// Also false after a destroy, when the slice is gone.
function isActiveSession(ctx: Ctx, abortController: AbortController): boolean {
  return (
    ctx.isInjected(aiSessionCtx.key) &&
    ctx.get(aiSessionCtx.key).abortController === abortController
  )
}

/// Return true while the session of `abortController` is the active
/// session and owns the current stream.
function ownsActiveStream(ctx: Ctx, abortController: AbortController): boolean {
  return (
    isActiveSession(ctx, abortController) &&
    ctx.get(aiSessionCtx.key).streamOwnedByAI
  )
}

/// End a session that failed, then report the error with `onError`. The
/// cleanup comes first, so that the handler sees no running session and
/// no stream of the session. A handler that makes the editor read-only
/// then aborts nothing, and a run that the handler starts stays. Does
/// nothing when the session is not active, because it was aborted.
function failSession(
  ctx: Ctx,
  abortController: AbortController,
  error: MilkdownError
): void {
  if (!isActiveSession(ctx, abortController)) return
  const ownsStream = ownsActiveStream(ctx, abortController)
  // Clear the session before the stream abort, so that the read-only
  // hook in the abort dispatch finds no session.
  // The host gets the error also when the stream abort throws.
  clearActiveSession(ctx)
  try {
    abortOwnedStream(ctx, ownsStream, { keep: false })
  } finally {
    emitAIError(ctx, error)
  }
}

/// Clear the live (`abortController`, `label`) portion of the session
/// while preserving the `last*` fields used by the diff-actions Retry
/// button.
function clearActiveSession(ctx: Ctx): void {
  const current = ctx.get(aiSessionCtx.key)
  ctx.set(aiSessionCtx.key, {
    ...current,
    abortController: null,
    label: '',
    streamOwnedByAI: false,
  })
}

// ---------------------------------------------------------------------------
// Async provider runner
// ---------------------------------------------------------------------------

async function runProvider(
  ctx: Ctx,
  provider: AIProvider,
  promptContext: AIPromptContext,
  abortController: AbortController
): Promise<void> {
  try {
    const initialPos = streamingPluginKey.getState(
      ctx.get(editorViewCtx).state
    )?.insertPos
    const iterable = provider(promptContext, abortController.signal)
    const commands = ctx.get(commandsCtx)
    // Host code can end the AI stream and start its own stream while the
    // provider runs. The AI output then must not go into that stream, and
    // the AI session must not end it. The provider still gets the signal,
    // so that it stops its request. The session is cleared first, so that
    // an abort listener that calls `abortAICmd` finds no session.
    const releaseProvider = () => {
      if (isActiveSession(ctx, abortController)) clearActiveSession(ctx)
      abortController.abort()
    }
    for await (const chunk of iterable) {
      if (abortController.signal.aborted) return
      if (!ownsActiveStream(ctx, abortController)) return releaseProvider()
      commands.call(pushChunkCmd.key, chunk)
    }
    if (abortController.signal.aborted) return
    if (!ownsActiveStream(ctx, abortController)) return releaseProvider()
    // Streaming is complete, so hand off to diff review when the config
    // asks for it. The ownership flag flips before the dispatch, so the
    // diff-actions panel reads `true` in the update cycle of the same
    // transaction. The flag reverts when no review starts. A rejected
    // dispatch does this, for example when host code already ended the
    // streaming session. An output with no change also does this,
    // because plugin-diff does not start an empty review. Otherwise the
    // next diff review started by hand would count as AI-owned.
    // `clearActiveSession` keeps `diffOwnedByAI` on purpose, because the
    // panel clears it on the true to false edge of the diff, and that
    // edge never fires when no review starts.
    const config = ctx.get(aiProviderConfig.key)
    const { state: endState } = ctx.get(editorViewCtx)
    const stream = streamingPluginKey.getState(endState)
    if (config.diffReviewOnEnd) {
      const cur = ctx.get(aiSessionCtx.key)
      // Retry the same selection. A cursor can span an empty block in
      // the stream, so shift the saved endpoints instead of copying it.
      const shift =
        initialPos != null && stream?.insertPos != null
          ? stream.insertPos - initialPos
          : 0
      ctx.set(aiSessionCtx.key, {
        ...cur,
        diffOwnedByAI: true,
        lastFrom: cur.lastFrom + shift,
        lastTo: cur.lastTo + shift,
      })
    }
    // The run is complete, so clear the session before the end dispatch.
    // The editor can become read-only in that dispatch, for example with
    // an `editable` prop that reads the diff state. The read-only hook
    // then finds no session, and reports no abort for a complete run.
    // The final flush of `endStreamingCmd` can throw before the dispatch,
    // for example in a custom `insertStrategy`. The stream is then still
    // the stream of this session, so abort it and report the error here.
    const reviewBefore = !!diffPluginKey.getState(endState)?.active
    clearActiveSession(ctx)
    // Abort the stream while it is still the stream of this run, and
    // report the error. The host gets the error also when the stream
    // abort throws.
    // `endStreamingCmd` starts the diff review also when a filter rejects
    // its end transaction. The diff plugin then blocks the rollback, so
    // clear that review first.
    const failEnd = (failure: MilkdownError) => {
      try {
        const { state: before } = ctx.get(editorViewCtx)
        if (!reviewBefore && diffPluginKey.getState(before)?.active) {
          commands.call(clearDiffReviewCmd.key)
        }
        const { state: current } = ctx.get(editorViewCtx)
        if (streamingPluginKey.getState(current) === stream) {
          commands.call(abortStreamingCmd.key, { keep: false })
        }
      } finally {
        const cur = ctx.get(aiSessionCtx.key)
        ctx.set(aiSessionCtx.key, { ...cur, diffOwnedByAI: false })
        emitAIError(ctx, failure)
      }
    }
    let dispatched: boolean
    try {
      dispatched = commands.call(endStreamingCmd.key, {
        diffReview: config.diffReviewOnEnd,
      })
    } catch (error) {
      failEnd(aiProviderError(error))
      return
    }
    // A `filterTransaction` can reject the end transaction, and
    // `endStreamingCmd` then still returns true. The stream then stays
    // active and blocks edits, so abort it.
    if (streamingPluginKey.getState(ctx.get(editorViewCtx).state) === stream) {
      failEnd(aiProviderError(new Error('The end of the stream was rejected')))
      return
    }
    const reviewStarted =
      dispatched &&
      !!diffPluginKey.getState(ctx.get(editorViewCtx).state)?.active
    if (config.diffReviewOnEnd && !reviewStarted) {
      const cur = ctx.get(aiSessionCtx.key)
      ctx.set(aiSessionCtx.key, { ...cur, diffOwnedByAI: false })
    }
  } catch (error) {
    if (abortController.signal.aborted) return
    failSession(ctx, abortController, aiProviderError(error))
  } finally {
    // Clean up only while the slice exists and this session stays the
    // active one. After a destroy the slice is gone, so no ctx is read.
    // After an abort and an immediate restart, the new session owns the
    // ctx, and this one must leave it alone.
    if (isActiveSession(ctx, abortController)) clearActiveSession(ctx)
  }
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

/// Start an AI session: capture context, start streaming, and call the
/// provider asynchronously. The command returns synchronously; the
/// provider runs in the background.
///
/// When the user has a text selection, the streamed output replaces the
/// selected text. The provider also receives the selected text in
/// `AIPromptContext.selection` for context-aware generation.
///
/// In a read-only editor (`view.editable` is `false`) the command returns
/// false, also in a dry run, and calls no provider. When the editor
/// becomes read-only while the command runs, for example in
/// `buildContext`, the session is aborted, the command returns false, and
/// the provider is not called.
export const runAICmd = $command('RunAI', (ctx) => {
  return (options?: RunAIOptions) => (state, dispatch) => {
    if (!options?.instruction) return false

    const config = ctx.get(aiProviderConfig.key)
    if (!config.provider) return false

    // Read-only means that no party changes the document. Read the value
    // each time, so the command works again when the editor is editable.
    if (!ctx.get(editorViewCtx).editable) return false

    // Reject if a session is already running, streaming is active, or
    // diff review is active (the diff plugin blocks non-diff transactions,
    // so streaming flushes would be silently rejected).
    const session = ctx.get(aiSessionCtx.key)
    if (session.abortController) return false
    if (streamingPluginKey.getState(state)?.active) return false
    if (diffPluginKey.getState(state)?.active) return false

    // Dry run: an undefined dispatch means ProseMirror probes whether
    // the command can run. Every precondition check above is free of
    // side effects, so the probe returns true here.
    if (!dispatch) return true

    // The session label is set before the streaming plugin starts, so
    // the streaming-indicator widget reads the right label when it first
    // builds its decoration. An empty string means the caller supplied
    // no label, and the widget falls back to its configured
    // `fallbackLabel`. `lastInstruction` and `lastLabel` are stored here
    // too, so the diff-actions Retry button can re-run the same prompt.
    // `abortController` is set only after the start dispatch. The editor
    // can become read-only in that dispatch, for example with an
    // `editable` prop that reads the streaming state. The read-only hook
    // then finds no session, and this command does the abort below, with
    // the stream cleanup before `onAbort`.
    const abortController = new AbortController()
    const { from, to } = state.selection
    ctx.set(aiSessionCtx.key, {
      abortController: null,
      label: options.label ?? '',
      lastInstruction: options.instruction,
      lastLabel: options.label,
      lastFrom: from,
      lastTo: to,
      // Reset every run; only the success path that hands off to diff
      // review flips it back on.
      diffOwnedByAI: false,
      // On before the start dispatch, so that the streaming indicator
      // turns it off when a host callback ends the stream in that
      // dispatch. With no `abortController`, the read-only hook aborts
      // nothing yet.
      streamOwnedByAI: true,
    })

    // Start streaming. A non-empty selection is replaced.
    const commands = ctx.get(commandsCtx)
    const insertAt = state.selection.empty
      ? ('cursor' as const)
      : ('selection' as const)
    if (
      !commands.call(startStreamingCmd.key, {
        insertAt,
        diffReview: config.diffReviewOnEnd,
      })
    ) {
      clearActiveSession(ctx)
      return false
    }
    // A host callback in the start dispatch can end the stream, and can
    // start a new run or a stream of its own. Leave that run or stream
    // alone, and do not run the provider.
    // A `filterTransaction` can also reject the start transaction, and
    // `startStreamingCmd` then still returns true with no active stream.
    const started = ctx.get(aiSessionCtx.key)
    if (started.abortController) return false
    const streamActive = !!streamingPluginKey.getState(
      ctx.get(editorViewCtx).state
    )?.active
    if (!started.streamOwnedByAI || !streamActive) {
      clearActiveSession(ctx)
      return false
    }
    ctx.set(aiSessionCtx.key, { ...started, abortController })
    if (!ctx.get(editorViewCtx).editable) {
      abortAIForReadonly(ctx)
      return false
    }

    // A try/catch guards everything after `startStreamingCmd`. A throw
    // from `buildContext` or from any other call has to abort the
    // streaming session, which would otherwise lock the editor.
    let promptContext: AIPromptContext
    try {
      const buildContext = config.buildContext ?? defaultBuildContext
      promptContext = buildContext(ctx, options.instruction)
    } catch (error) {
      // When `buildContext` destroys the editor and then throws, the
      // slices are gone and the session is aborted. No ctx is read then.
      if (!ctx.isInjected(aiSessionCtx.key)) return false
      // `buildContext` can make the editor read-only before it throws.
      // The read-only abort then cleared this session, and `onAbort` can
      // have started a new run. `failSession` then leaves that run alone,
      // and reports no error for a session that is already aborted.
      failSession(ctx, abortController, aiBuildContextError(error))
      return false
    }

    // `buildContext` can make the editor read-only. The read-only abort
    // then cleared this session, so the provider must not get the prompt
    // context.
    if (!isActiveSession(ctx, abortController)) return false

    // Fire and forget: the provider pushes chunks asynchronously.
    // `startStreamingCmd` already dispatched its own transaction, so a
    // dispatch of `state.tr` here would overwrite the state of the
    // streaming plugin with a stale doc.
    void runProvider(ctx, config.provider, promptContext, abortController)

    return true
  }
})

/// Abort the current AI session. Signals the provider to stop and
/// delegates to `abortStreamingCmd` if streaming is still active.
/// Returns true whenever an AI session was actually cleaned up. Then
/// `AIFeatureConfig.onAbort` gets `'user'`.
export const abortAICmd = $command('AbortAI', (ctx) => {
  return (options?: { keep?: boolean }) => (_state, dispatch) => {
    const session = ctx.get(aiSessionCtx.key)
    // Dry-run: return whether there's something to abort, without
    // performing any side effects.
    if (!dispatch) return !!session.abortController

    return abortSession(ctx, options, 'user')
  }
})

withMeta(aiProviderConfig, {
  displayName: 'Ctx<aiProviderConfig>',
  group: 'AI',
})

withMeta(aiSessionCtx, {
  displayName: 'Ctx<aiSession>',
  group: 'AI',
})

withMeta(runAICmd, {
  displayName: 'Command<runAICmd>',
  group: 'AI',
})

withMeta(abortAICmd, {
  displayName: 'Command<abortAICmd>',
  group: 'AI',
})
