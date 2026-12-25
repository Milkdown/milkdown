import type { ToolContext, ToolSpec } from './tools/context'
import type {
  AgentErrorCode,
  AgentToolDefinition,
  AgentToolResult,
  AgentToolsBuilder,
} from './types'

import { errorReason, fail, internalError } from './__internal__/result'
import { readHint } from './tools/context'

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
    new Promise((resolve) => resolve(returned)).catch(() => {})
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
/// microtask of the tool can run. All values from the host are not
/// trusted: a read of a field, a call of `then` or a conversion to text
/// can throw. Thus each call has one way out, `finish`, which ends the
/// call before it reads a value, and which never throws. `dispatch`
/// is closed while the session reads the value that `run` returned. See
/// `CallPhase`. A reaction that an async `run` adds to its own promise
/// can run before the end. This is a documented limit.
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
      let phase: CallPhase = 'running'
      // `true` when `dispatch` applied a change in this call. In the
      // `'review'` mode, a staged change counts, because the model reads
      // the working document.
      let changed = false
      const dispatch: ToolContext['dispatch'] = (tr) => {
        if (readOnly)
          throw new Error(
            `The tool ${name} has readOnly: true, so it cannot change the document.`
          )
        if (phase === 'settled')
          throw new Error(
            `The call of ${name} has ended, so it cannot change the document.`
          )
        if (phase === 'inspecting')
          throw new Error(
            `The run function of ${name} has returned, so it cannot change the document.`
          )
        if (!isActive())
          throw new Error(
            `The agent session is closed, so ${name} cannot change the document.`
          )
        const before = context.getState().doc
        try {
          const applied = context.dispatch(tr)
          if (applied) changed = true
          return applied
        } catch (error) {
          if (context.getState().doc === before) throw error
          // The change is in the document. A throw would make the result
          // an `internal_error`, and the model could make the change a
          // second time.
          changed = true
          console.error(
            `[Milkdown]: The agent tool ${name} changed the document, but an error occurred after the change.`,
            error
          )
          return true
        }
      }
      // The one way out of a call. It ends the call first, then makes
      // the result only from values that it holds. It never throws, so
      // the session does not format a value of the host.
      const finish = (outcome: Outcome): AgentToolResult => {
        phase = 'settled'
        let result: AgentToolResult | undefined
        let error: unknown
        if (outcome.ok) {
          try {
            result = readResult(outcome.value)
          } catch (thrown) {
            error = thrown
          }
        } else {
          error = outcome.error
        }
        if (!result)
          return changed
            ? changedResult(name, error, readHint(context))
            : internalError(name, error)
        // The model must know that the change is in the document, also
        // for an error that the tool reports.
        if (changed && !result.ok) {
          const hint = readHint(context)
          return fail(
            result.error.code,
            `${result.error.message} ${name} changed the document before this error, so ${hint ? `read the document again${hint} before you repeat the call` : 'do not repeat the call, and read the document again before you change it'}.`
          )
        }
        return result
      }

      let returned: unknown
      try {
        returned = run(input, {
          ctx: context.ctx,
          signal,
          getState: context.getState,
          approvedState: approved ?? context.getState(),
          dispatch,
        })
      } catch (error) {
        return finish({ ok: false, error })
      }
      // `run` returned. The reads of the value below are code of the
      // host, for example a `then` getter, but not a part of `run`.
      phase = 'inspecting'
      let thenable: boolean
      try {
        thenable = isThenable(returned)
      } catch (error) {
        return finish({ ok: false, error })
      }
      if (!thenable) return finish({ ok: true, value: returned })
      // The promise of this package reads `then` of the value of the
      // host. When the read or the call throws, the promise rejects.
      // Thus no method of the value runs here.
      const promise = new Promise<unknown>((resolve) => resolve(returned))
      // The call waits for the promise of an async `run`, which can
      // still call `dispatch` until it settles.
      phase = 'pending'
      return promise.then(
        (value) => finish({ ok: true, value }),
        (error: unknown) => finish({ ok: false, error })
      )
    },
  }
}

/// The phase of one call of a host tool. `dispatch` works only in
/// `running` and `pending`.
///
/// - `running`: `run` runs.
/// - `inspecting`: `run` returned, and the session reads the returned
///   value, for example its `then`.
/// - `pending`: the call waits for the promise that `run` returned.
/// - `settled`: the call has a result.
type CallPhase = 'running' | 'inspecting' | 'pending' | 'settled'

/// What `run` of a host tool gave: a value, or a thrown or rejected
/// error.
type Outcome =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly error: unknown }

/// The result for a host tool that failed after it changed the
/// document.
function changedResult(
  name: string,
  error: unknown,
  hint: string
): AgentToolResult {
  return fail(
    'internal_error',
    `${name} changed the document, but an internal error occurred after the change: ${errorReason(error)}. Do not call ${name} again for this change. Read the document again${hint} before you change it.`
  )
}

/// Make a result from the value that `run` returned. Each field is read
/// once, and the result is a new object with these values. Thus a getter
/// cannot give one value to the check and another to the model. Throws
/// for a value that is not a result. A getter of the value can also
/// throw.
function readResult(value: unknown): AgentToolResult {
  if (typeof value === 'object' && value !== null) {
    const { ok } = value as { ok?: unknown }
    if (ok === true) {
      const { content } = value as { content?: unknown }
      if (typeof content === 'string') return { ok: true, content }
    } else if (ok === false) {
      const { error } = value as { error?: unknown }
      if (typeof error === 'object' && error !== null) {
        const { code, message } = error as { code?: unknown; message?: unknown }
        if (typeof code === 'string' && typeof message === 'string')
          return fail(code as AgentErrorCode, message)
      }
    }
  }
  throw new Error(
    'the tool did not return a result of the form { ok: true, content } or { ok: false, error: { code, message } }'
  )
}
