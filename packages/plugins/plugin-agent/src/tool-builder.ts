import type { ToolContext, ToolSpec } from './tools/context'
import type {
  AgentToolDefinition,
  AgentToolResult,
  AgentToolsBuilder,
} from './types'

/// The names that all supported providers accept. The Chat Completions
/// API of OpenAI accepts at most 64 characters.
const namePattern = /^[a-zA-Z0-9_-]{1,64}$/

/// Run `build` on a builder with `specs`, and return the new list of
/// tools. Throws the errors of `build`. `isActive` tells if the session
/// of the tools is active.
export function buildToolSpecs(
  specs: readonly ToolSpec[],
  context: ToolContext,
  isActive: () => boolean,
  build: (builder: AgentToolsBuilder) => void
): ToolSpec[] {
  let list = [...specs]
  let open = true
  const guard = (method: string) => {
    if (!open)
      throw new TypeError(
        `AgentToolsBuilder.${method} was called after agentConfig.buildTools returned. Use the builder only in the callback.`
      )
  }

  const builder: AgentToolsBuilder = {
    add: (tool) => {
      guard('add')
      checkDefinition(tool)
      if (list.some((item) => item.name === tool.name))
        throw new TypeError(
          `The session already has a tool with the name "${tool.name}". Each tool needs a different name.`
        )
      list.push(toSpec(tool, context, isActive))
      return builder
    },
    remove: (name) => {
      guard('remove')
      list = list.filter((item) => item.name !== name)
      return builder
    },
    filter: (predicate) => {
      guard('filter')
      list = list.filter((item) =>
        predicate({ name: item.name, readOnly: item.readOnly })
      )
      return builder
    },
    has: (name) => {
      guard('has')
      return list.some((item) => item.name === name)
    },
  }

  let returned: unknown
  try {
    returned = build(builder)
  } finally {
    open = false
  }
  // An async callback adds its tools after the session starts. Then the
  // builder throws, and the host does not see the error.
  if (isThenable(returned)) {
    // The host gets the `TypeError` below. Thus handle the rejection of
    // the promise, so that it is not an unhandled rejection.
    Promise.resolve(returned).catch(() => {})
    throw new TypeError(
      'agentConfig.buildTools must be synchronous. It returned a promise. Add the tools before the callback returns.'
    )
  }
  return list
}

function isThenable(value: unknown): value is PromiseLike<unknown> {
  return (
    (typeof value === 'object' || typeof value === 'function') &&
    value !== null &&
    typeof (value as { then?: unknown }).then === 'function'
  )
}

/// Throw a `TypeError` for a definition that a session cannot use.
function checkDefinition(tool: AgentToolDefinition): void {
  const value = tool as Partial<AgentToolDefinition> | null | undefined
  const name = value?.name
  const problem =
    typeof name !== 'string' || !namePattern.test(name)
      ? `"name" must match ${namePattern}. Got ${JSON.stringify(name)}.`
      : typeof value!.description !== 'string'
        ? '"description" must be a string.'
        : value!.inputSchema?.type !== 'object'
          ? '"inputSchema" must be a JSON Schema with the type "object".'
          : typeof value!.readOnly !== 'boolean'
            ? '"readOnly" must be true or false.'
            : typeof value!.run !== 'function'
              ? '"run" must be a function.'
              : undefined
  if (problem)
    throw new TypeError(`The agent tool definition is not valid: ${problem}`)
}

/// Make the spec of a host tool. The session adds its checks around
/// `run`. The spec keeps the fields of the definition at the time of
/// `add`, so a later change of the definition does not change the tool.
///
/// Each call gets its own `dispatch`. It throws when the session is not
/// active, or when `run` of this call has settled. Thus a tool that
/// still runs after `dispose`, or a callback that the tool left behind,
/// cannot change the document without the checks of the session. For a
/// synchronous `run`, the call settles when `run` returns, before a
/// microtask of the tool can run.
function toSpec(
  tool: AgentToolDefinition,
  context: ToolContext,
  isActive: () => boolean
): ToolSpec {
  const { name, description, inputSchema, readOnly, run } = tool
  return {
    name,
    description,
    inputSchema,
    readOnly,
    run: (input, signal, approved) => {
      let settled = false
      const dispatch: ToolContext['dispatch'] = (tr) => {
        if (readOnly)
          throw new Error(
            `The tool ${name} has readOnly: true, so it cannot change the document.`
          )
        if (settled)
          throw new Error(
            `The call of ${name} has ended, so it cannot change the document.`
          )
        if (!isActive())
          throw new Error(
            `The agent session is closed, so ${name} cannot change the document.`
          )
        const before = context.getState().doc
        try {
          return context.dispatch(tr)
        } catch (error) {
          if (context.getState().doc === before) throw error
          // The change is in the document. A throw would make the result
          // an `internal_error`, and the model could make the change a
          // second time.
          console.error(
            `[Milkdown]: The agent tool ${name} changed the document, but an error occurred after the change.`,
            error
          )
          return true
        }
      }
      const finish = (result: AgentToolResult) => {
        settled = true
        if (!isResult(result))
          throw new Error(
            'the tool did not return a result of the form { ok: true, content } or { ok: false, error: { code, message } }'
          )
        return result
      }
      let returned: AgentToolResult | Promise<AgentToolResult>
      try {
        returned = run(input, {
          ctx: context.ctx,
          signal,
          approvedState: approved ?? context.getState(),
          dispatch,
        })
      } catch (error) {
        settled = true
        throw error
      }
      if (!isThenable(returned)) return finish(returned)
      return Promise.resolve(returned).then(finish, (error: unknown) => {
        settled = true
        throw error
      })
    },
  }
}

function isResult(value: unknown): value is AgentToolResult {
  if (typeof value !== 'object' || value === null) return false
  const result = value as Record<string, unknown>
  if (result.ok === true) return typeof result.content === 'string'
  if (result.ok !== false) return false
  const error = result.error as Record<string, unknown> | null | undefined
  return typeof error?.code === 'string' && typeof error.message === 'string'
}
