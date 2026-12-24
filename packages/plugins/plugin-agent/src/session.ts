import type { Ctx } from '@milkdown/ctx'

import { editorViewCtx, serializerCtx } from '@milkdown/core'
import { agentSessionActive } from '@milkdown/exception'
import { $ctx } from '@milkdown/utils'

import type {
  ReadRecord,
  ToolContext,
  ToolFactory,
  ToolSpec,
} from './tools/context'
import type {
  AgentSession,
  AgentTool,
  AgentToolCallOptions,
  AgentToolResult,
} from './types'

import { fail } from './__internal__/result'
import { withMeta } from './__internal__/with-meta'
import { agentConfig, defaultMaxReadChars } from './agent-config'
import { createBlockSerializer } from './format'
import { readTools } from './tools'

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
/// const session = editor.action(createAgentSession())
/// const result = await session.call('read_document', { from: 'b3' })
/// ```
///
/// An editor has at most one active session. When a session is active,
/// this function throws a `MilkdownError` with the code
/// `agentSessionActive`. This is an error of the host, not of the model.
/// Call `dispose` on the active session first.
///
/// The session reads `maxReadChars` from `agentConfig` when you create
/// it, and `canUse` at each call.
export function createAgentSession() {
  return (ctx: Ctx): AgentSession => openSession(ctx, readTools).session
}

/// Open a session with the tools of `factories`. Returns the session and
/// the context that its tools share. `createAgentSession` calls it with
/// the tools of this package. It is not part of the public API.
export function openSession(
  ctx: Ctx,
  factories: readonly ToolFactory[]
): { session: AgentSession; context: ToolContext } {
  if (ctx.get(agentSessionCtx.key)) throw agentSessionActive()

  const config = ctx.get(agentConfig.key)
  const maxReadChars = config.maxReadChars ?? defaultMaxReadChars
  if (!Number.isInteger(maxReadChars) || maxReadChars < minReadChars)
    throw new RangeError(
      `agentConfig.maxReadChars must be an integer of at least ${minReadChars}. Got ${maxReadChars}.`
    )

  const reads = new Map<string, ReadRecord>()
  const context: ToolContext = {
    ctx,
    maxReadChars,
    getState: () => ctx.get(editorViewCtx).state,
    serializeBlock: createBlockSerializer(ctx.get(serializerCtx)),
    markRead: (blocks, { full }) => {
      for (const { ref, rev } of blocks) {
        const last = reads.get(ref)
        if (!full && last?.full && last.rev === rev) continue
        reads.set(ref, { rev, full })
      }
    },
    reads,
  }

  // The session is active while the context holds it. The editor
  // removes the context when it is destroyed.
  const isActive = () =>
    ctx.isInjected(agentSessionCtx.key) &&
    ctx.get(agentSessionCtx.key) === session

  const tools: AgentTool[] = []
  const byName = new Map<string, AgentTool>()
  for (const factory of factories) {
    const tool = wrap(factory(context))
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
        const blocked = check(options)
        if (blocked) return blocked

        // An error of `canUse` is an error of the host. It rejects the
        // promise.
        const { canUse } = ctx.get(agentConfig.key)
        if (canUse && !(await canUse(tool, input))) {
          return fail(
            'denied',
            `The host did not allow this call of ${tool.name}. Do not try the same call again. Continue without it, or ask the user.`
          )
        }

        // `canUse` can wait for the user. Check again after it.
        const late = check(options)
        if (late) return late
        try {
          return await spec.run(input, options.signal)
        } catch (error) {
          const reason = error instanceof Error ? error.message : String(error)
          return fail(
            'internal_error',
            `${tool.name} failed with an internal error: ${reason}. The cause is not your input. The same call can fail again. Try a different call, or tell the user.`
          )
        }
      },
    }
    return tool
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
    tools,
    call: async (name, input, options) => {
      const tool = byName.get(name)
      if (!tool) {
        const blocked = check(options ?? {})
        if (blocked) return blocked
        const names = tools.map((item) => item.name).join(', ')
        return fail(
          'unknown_tool',
          `No tool has the name "${name}". The tools are: ${names}.`
        )
      }
      return tool.execute(input, options)
    },
    dispose: () => {
      if (isActive()) ctx.set(agentSessionCtx.key, null)
    },
  }

  ctx.set(agentSessionCtx.key, session)
  return { session, context }
}
