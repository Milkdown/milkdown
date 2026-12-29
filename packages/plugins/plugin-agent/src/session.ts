import type { Ctx } from '@milkdown/ctx'
import type { Transaction } from '@milkdown/prose/state'

import {
  editorViewCtx,
  serializerCtx,
  editorHistoryCtx,
  transactionOriginMeta,
} from '@milkdown/core'
import { agentSessionActive } from '@milkdown/exception'
import { createNodeSignature } from '@milkdown/prose'
import { $ctx } from '@milkdown/utils'

import type { Listeners } from './overlay'
import type {
  ReadRecord,
  ToolContext,
  ToolFactory,
  ToolSpec,
} from './tools/context'
import type {
  AgentSession,
  AgentSessionMode,
  AgentSessionOptions,
  AgentTool,
  AgentToolCallOptions,
  AgentToolResult,
} from './types'

import { fail, internalError } from './__internal__/result'
import { isThenable } from './__internal__/thenable'
import { withMeta } from './__internal__/with-meta'
import {
  agentConfig,
  defaultMaxReadChars,
  defaultMaxWriteChars,
} from './agent-config'
import { createBlockSerializer } from './format'
import { createOverlay } from './overlay'
import { agentWatchCtx } from './review'
import { buildToolSpecs } from './tool-builder'
import { readTools, writeTools } from './tools'
import { lockedResult, refusedResult } from './tools/write'

/// The smallest value of `AgentConfig.maxReadChars`.
const minReadChars = 100

/// The context that holds the active agent session of the editor, or
/// `null` when no session is active. `createAgentSession` sets it, and
/// `dispose` clears it. Read it to know if an agent works on the editor.
/// Do not set it.
export const agentSessionCtx = $ctx<AgentSession | null, 'agentSession'>(
  null,
  'agentSession'
)

withMeta(agentSessionCtx, {
  displayName: 'Ctx<agentSession>',
  group: 'Agent',
})

/// Create an agent session for the editor. Use it with `editor.action`:
///
/// ```ts
/// const session = editor.action(createAgentSession({ mode: 'review' }))
/// const result = await session.call('read_document', { from: 'b3' })
/// ```
///
/// `options.mode` is required. See `AgentSessionMode`. In the
/// `'direct'` mode, each call of a write tool changes the document at
/// once. In the `'review'` mode, the session keeps the changes of the
/// agent as pending changes, and `commit` starts a diff review of them.
/// For a bad mode, this function throws a `TypeError`. The `'review'`
/// mode needs the diff plugin of `@milkdown/plugin-diff` in the editor.
/// Without it, this function throws an `Error`.
///
/// The editor must apply a dispatched transaction at once, in
/// `view.dispatch`, as Milkdown does by default. A write tool finds a
/// locked editor when the document did not change after the dispatch.
/// With a `dispatchTransaction` that applies later, each write returns
/// `editor_locked`.
///
/// An editor has at most one active session. When a session is active,
/// this function throws a `MilkdownError` with the code
/// `agentSessionActive`. This is an error of the host, not of the model.
/// Call `dispose` on the active session first.
///
/// The session reads `maxReadChars`, `maxWriteChars`, `history` and
/// `buildTools` from `agentConfig` when you create it, `canUse` at each
/// call, and `checkWrite` at each write. An error of `buildTools`, such
/// as a duplicate tool name, is an error of the host: this function
/// throws it, and no session starts.
export function createAgentSession(options: AgentSessionOptions) {
  const mode = (options as Partial<AgentSessionOptions> | undefined)?.mode
  if (mode !== 'direct' && mode !== 'review')
    throw new TypeError(
      `createAgentSession needs the option mode: 'direct' or 'review'. Got ${mode === undefined ? 'no mode' : JSON.stringify(mode)}.`
    )
  return (ctx: Ctx): AgentSession =>
    openSession(ctx, [...readTools, ...writeTools], mode).session
}

/// Open a session with the tools of `factories`. Returns the session and
/// the context that its tools share. `createAgentSession` calls it with
/// the tools of this package. It is not part of the public API.
export function openSession(
  ctx: Ctx,
  factories: readonly ToolFactory[],
  mode: AgentSessionMode = 'direct'
): { session: AgentSession; context: ToolContext } {
  if (ctx.get(agentSessionCtx.key)) throw agentSessionActive()

  const config = ctx.get(agentConfig.key)
  const maxReadChars = config.maxReadChars ?? defaultMaxReadChars
  if (!Number.isInteger(maxReadChars) || maxReadChars < minReadChars)
    throw new RangeError(
      `agentConfig.maxReadChars must be an integer of at least ${minReadChars}. Got ${maxReadChars}.`
    )
  const maxWriteChars = config.maxWriteChars ?? defaultMaxWriteChars
  if (!Number.isInteger(maxWriteChars) || maxWriteChars < 1)
    throw new RangeError(
      `agentConfig.maxWriteChars must be an integer of at least 1. Got ${maxWriteChars}.`
    )
  const { history } = config

  const reads = new Map<string, ReadRecord>()
  // The names of the tools of the session, when the list is complete.
  let toolNames: ReadonlySet<string> = new Set()
  const signature = createNodeSignature(config.ignoreAttrs)
  const listeners: Listeners = { change: new Set(), review: new Set() }
  const overlay =
    mode === 'review'
      ? createOverlay(ctx, { signature, reads, listeners })
      : undefined
  const context: ToolContext = {
    ctx,
    maxReadChars,
    maxWriteChars,
    getState: () => overlay?.getState() ?? ctx.get(editorViewCtx).state,
    serializeBlock: createBlockSerializer(ctx.get(serializerCtx)),
    signature,
    markRead: (blocks, { full }) => {
      for (const { ref, rev } of blocks) {
        const last = reads.get(ref)
        if (!full && last?.rev === rev) continue
        reads.set(ref, { rev, full })
      }
    },
    markReadRange: ({ ref, rev }, from, to, length) => {
      const last = reads.get(ref)
      if (last?.rev === rev && last.full) return
      let seen = last?.rev === rev ? (last.seen ?? 0) : 0
      if (from <= seen) seen = Math.max(seen, to)
      reads.set(
        ref,
        seen >= length ? { rev, full: true } : { rev, full: false, seen }
      )
    },
    dispatch: (tr) => {
      if (overlay) return overlay.dispatch(tr)
      const view = ctx.get(editorViewCtx)
      // The agent does not change the document of a read-only editor,
      // and does not call the history adapter for it. The check
      // runs at the time of the write, so a change of `editable` while
      // a call waits has an effect at once.
      if (!context.writable()) return false
      const before = view.state.doc
      if (tr.getMeta(transactionOriginMeta) == null)
        tr.setMeta(transactionOriginMeta, 'agent')
      // Each change of the agent is one undo step, in the history that is
      // in effect now. A group of that history is not used here: it would
      // end the group of other code also when the editor refuses the write.
      const closeStep = (tr: Transaction) =>
        ctx.get(editorHistoryCtx)?.closeGroup(tr)
      const beginWrite = () =>
        (history ? history.beginWrite?.(tr) : closeStep(tr)) ?? tr
      const endWrite = () => {
        const end = history
          ? history.endWrite?.(view.state)
          : closeStep(view.state.tr)
        if (end) view.dispatch(end)
      }
      try {
        view.dispatch(beginWrite())
      } catch (error) {
        // A plugin view can throw after the editor set the new state.
        // Then end the write all the same, so that the next change of
        // the user does not join the undo step of the agent.
        if (view.state.doc !== before) {
          try {
            endWrite()
          } catch {
            // Throw the first error, which tells the cause.
          }
        }
        throw error
      }
      // The editor applies a transaction at once in `dispatch`. When a
      // plugin filters the transaction out, the document is the same.
      // Then nothing was written, so do not end an undo step: the
      // transaction of `endWrite` would split the step of the user.
      const applied = view.state.doc !== before
      if (applied) endWrite()
      return applied
    },
    writable: () => !!overlay || ctx.get(editorViewCtx).editable,
    checkWrite: (tool, input, tr, range) => {
      // A write to a read-only editor cannot happen, so the hook does
      // not run, and the model gets the message that tells it to stop.
      if (!context.writable()) return lockedResult(context, tool)
      const hook = ctx.get(agentConfig.key).checkWrite
      if (!hook) return undefined
      // The check for a promise reads `then` of the value, which can
      // throw. Thus it runs with the hook, so that the error is reported.
      const { reason, thenable } = runHook(() => {
        const reason: unknown = hook({
          tool,
          input,
          before: tr.before,
          after: tr.doc,
          ...range,
        })
        return { reason, thenable: isThenable(reason) }
      })
      // The session does not wait for a promise. Its rejection is
      // reported below, not as an unhandled rejection.
      if (thenable) Promise.resolve(reason).catch(() => {})
      // The hook must not change the document of the write: the refs and
      // the stale check are valid only for this document.
      const now = overlay
        ? overlay.getState().doc
        : ctx.get(editorViewCtx).state.doc
      if (!isActive() || now !== tr.before)
        throw hostError(
          'agentConfig.checkWrite changed the editor or the agent session. It must not change them'
        )
      if (reason === undefined) return undefined
      // The write cannot wait: the refs and the stale check are valid
      // only in this synchronous step.
      if (thenable)
        throw hostError(
          'agentConfig.checkWrite returned a promise, but it must be synchronous'
        )
      if (typeof reason !== 'string' || reason.trim() === '')
        throw hostError(
          `agentConfig.checkWrite must return a reason with text, or undefined. It returned ${typeof reason === 'string' ? 'an empty reason' : reason === null ? 'null' : `a value of the type ${typeof reason}`}`
        )
      return refusedResult(tool, reason)
    },
    reads,
    hasTool: (name) => toolNames.has(name),
  }

  // The session is active while the context holds it. The editor
  // removes the context when it is destroyed.
  const isActive = () =>
    ctx.isInjected(agentSessionCtx.key) &&
    ctx.get(agentSessionCtx.key) === session

  let specs = factories.map((factory) => factory(context))
  if (config.buildTools) {
    specs = buildToolSpecs(specs, context, isActive, config.buildTools)
    // The callback of the host can open a session on the same editor.
    // Keep that session, and do not start this one.
    if (ctx.get(agentSessionCtx.key)) throw agentSessionActive()
  }
  toolNames = new Set(specs.map((spec) => spec.name))
  const tools: AgentTool[] = []
  const byName = new Map<string, AgentTool>()
  for (const spec of specs) {
    const tool = wrap(spec)
    tools.push(tool)
    byName.set(tool.name, tool)
  }

  function wrap(spec: ToolSpec): AgentTool {
    const tool: AgentTool = {
      name: spec.name,
      description: spec.description,
      inputSchema: spec.inputSchema,
      readOnly: spec.readOnly,
      execute: async (input, maybeOptions) => {
        const options = maybeOptions ?? {}
        const blocked = check(options) ?? locked(tool.name)
        if (blocked) return blocked

        // An error of `canUse` is an error of the host. It rejects the
        // promise.
        const { canUse } = ctx.get(agentConfig.key)
        // The state that the host sees when it allows a call. A write
        // tool checks that its target did not change while `canUse`
        // waited.
        const approved = canUse ? context.getState() : undefined
        if (canUse && !(await canUse(tool, input))) {
          return notify(
            fail(
              'denied',
              `The host did not allow this call of ${tool.name}. Do not try the same call again. Continue without it, or ask the user.`
            )
          )
        }

        // `canUse` can wait for the user. Check again after it.
        const late = check(options) ?? locked(tool.name)
        if (late) return late
        try {
          return notify(await spec.run(input, options.signal, approved))
        } catch (error) {
          return notify(internalError(tool.name, error))
        }
      },
    }
    // A frozen tool cannot change after the session lists it.
    return Object.freeze(tool)
  }

  /// The `editor_locked` result during a review, with the notice. The
  /// model reads this result, so it gets the notice.
  function locked(name: string): AgentToolResult | undefined {
    const result = overlay?.locked(name)
    return result && notify(result)
  }

  /// Add the notice about dropped changes to a result. A session tells
  /// the agent about a dropped change once. An `aborted` or a
  /// `session_closed` result does not get it, also one of a host tool: a
  /// model often does not read an `aborted` result, so the notice waits
  /// for the next result.
  function notify(result: AgentToolResult): AgentToolResult {
    if (
      !result.ok &&
      (result.error.code === 'aborted' ||
        result.error.code === 'session_closed')
    )
      return result
    const notice = isActive() ? overlay?.takeNotice() : undefined
    if (!notice) return result
    return result.ok
      ? { ok: true, content: `${notice}\n${result.content}` }
      : {
          ok: false,
          error: {
            code: result.error.code,
            message: `${notice}\n${result.error.message}`,
          },
        }
  }

  function check({
    signal,
  }: AgentToolCallOptions): AgentToolResult | undefined {
    if (!isActive())
      return fail(
        'session_closed',
        'The agent session is closed, so no tool can run. Stop calling tools and tell the user.'
      )
    if (signal?.aborted)
      return fail(
        'aborted',
        'The call was canceled before it ran. Do not try it again unless the user asks.'
      )
    return undefined
  }

  const session: AgentSession = {
    tools: Object.freeze(tools),
    call: async (name, input, options) => {
      const tool = byName.get(name)
      if (!tool) {
        const blocked = check(options ?? {})
        if (blocked) return blocked
        const names = tools.map((item) => item.name).join(', ')
        return notify(
          fail(
            'unknown_tool',
            `No tool has the name "${name}". ${names ? `The tools are: ${names}.` : 'The session has no tools.'}`
          )
        )
      }
      return tool.execute(input, options)
    },
    get workingDoc() {
      return isActive() && overlay
        ? overlay.getState().doc
        : ctx.get(editorViewCtx).state.doc
    },
    get pending() {
      return isActive() && overlay ? overlay.pending() : []
    },
    get reviewing() {
      return isActive() && overlay ? overlay.reviewing() : false
    },
    commit: () =>
      isActive() && overlay ? overlay.commit() : { status: 'empty' },
    discard: () => {
      if (isActive()) overlay?.discard()
    },
    on: (event, listener) => {
      // Each call adds a listener, also for the same function.
      const own = (value: never) => listener(value)
      const set = listeners[event] as Set<typeof own>
      set.add(own)
      return () => {
        set.delete(own)
      }
    },
    dispose: () => {
      if (!isActive()) return
      ctx.set(agentSessionCtx.key, null)
      ctx.set(agentWatchCtx.key, null)
      listeners.change.clear()
      listeners.review.clear()
      overlay?.dispose()
    },
  }

  ctx.set(agentSessionCtx.key, session)
  if (overlay) ctx.set(agentWatchCtx.key, overlay.watch)
  return { session, context }
}

/// Report an error of `agentConfig.checkWrite` to the host developer,
/// who otherwise sees it only in the result for the model.
function reportHookError(error: unknown): void {
  console.error('[Milkdown]: agentConfig.checkWrite failed.', error)
}

/// Make and report an error of `agentConfig.checkWrite`.
function hostError(message: string): Error {
  const error = new Error(message)
  reportHookError(error)
  return error
}

/// Call the hook. Report the error that it throws, and throw it again.
function runHook<T>(call: () => T): T {
  try {
    return call()
  } catch (error) {
    reportHookError(error)
    throw error
  }
}
