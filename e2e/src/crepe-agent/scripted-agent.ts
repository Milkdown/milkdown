import type { AgentSession } from '@milkdown/plugin-agent'

import { toolResultText } from '@milkdown/plugin-agent'

// A scripted agent: it plays a fixed list of tool calls against an agent
// session, as a model does, with no model and no network. A step can
// compute its input from the results of the earlier calls, as a model
// reads the refs from the results.
//
// The agent stories `storybook/stories/crepe/agent` have a copy of this
// file, because the stories and the e2e pages do not share code.
// Keep the two copies the same, apart from the imports and this comment.

/// One tool call of the script, with the text that the model reads.
export interface AgentScriptCall {
  readonly tool: string
  readonly input: unknown
  readonly ok: boolean
  readonly text: string
}

/// What a step gets to compute its input.
export interface AgentScriptContext {
  /// The calls before this step, in order.
  readonly calls: readonly AgentScriptCall[]
  /// The text of the last result of `tool`, or of the last call when
  /// `tool` is not given. An empty string when there is no such call.
  readonly last: (tool?: string) => string
}

/// The input of a tool call.
export type AgentScriptInput = Readonly<Record<string, unknown>>

/// A step of a script: a tool call, or an action of the host between two
/// calls, for example a change of the user.
export type AgentScriptStep =
  | {
      readonly tool: string
      /// The input, or a function that computes it from the earlier
      /// results. The default is `{}`.
      readonly input?:
        | AgentScriptInput
        | ((context: AgentScriptContext) => AgentScriptInput)
    }
  | {
      /// A short text for the log, such as `The user types in b3.`
      readonly host: string
      readonly run: (context: AgentScriptContext) => void | Promise<void>
    }

/// One line of the log of a run.
export type AgentScriptEntry =
  | ({ readonly kind: 'call' } & AgentScriptCall)
  | { readonly kind: 'host'; readonly text: string }

export interface AgentScriptOptions {
  /// The time in milliseconds before each step, so that a person can
  /// watch the run. The default is 0.
  readonly delay?: number
  /// Called after each step.
  readonly onEntry?: (entry: AgentScriptEntry) => void
  /// Stops the run before the next step.
  readonly signal?: AbortSignal
}

/// Play `steps` against `session`, one after the other. Returns the
/// calls and their results.
export async function runAgentScript(
  session: AgentSession,
  steps: readonly AgentScriptStep[],
  options: AgentScriptOptions = {}
): Promise<AgentScriptCall[]> {
  const { delay = 0, onEntry, signal } = options
  const calls: AgentScriptCall[] = []
  const context: AgentScriptContext = {
    calls,
    last: (tool) => {
      for (let i = calls.length - 1; i >= 0; i--) {
        const call = calls[i]!
        if (tool === undefined || call.tool === tool) return call.text
      }
      return ''
    },
  }

  for (const step of steps) {
    if (delay > 0) await new Promise((resolve) => setTimeout(resolve, delay))
    if (signal?.aborted) break
    if ('host' in step) {
      await step.run(context)
      onEntry?.({ kind: 'host', text: step.host })
      continue
    }
    const input =
      (typeof step.input === 'function' ? step.input(context) : step.input) ??
      {}
    const result = await session.call(step.tool, input)
    const call: AgentScriptCall = {
      tool: step.tool,
      input,
      ok: result.ok,
      text: toolResultText(result),
    }
    calls.push(call)
    onEntry?.({ kind: 'call', ...call })
  }
  return calls
}

/// A block in the text of a tool result: its ref and its markdown. A
/// line of `get_outline` gives the heading and the size after the ref.
export interface ResultBlock {
  readonly ref: string
  readonly text: string
}

const markerLine = /^\s*\[(b\d+)\] ?(.*)$/

/// The blocks in the text of a result of `read_document`, `get_outline`,
/// `search_document`, `get_selection` or of a `stale` error, in order.
export function resultBlocks(text: string): ResultBlock[] {
  const blocks: { ref: string; lines: string[] }[] = []
  for (const line of text.split('\n')) {
    const marker = markerLine.exec(line)
    if (marker) {
      blocks.push({ ref: marker[1]!, lines: marker[2] ? [marker[2]] : [] })
      continue
    }
    blocks.at(-1)?.lines.push(line)
  }
  return blocks.map(({ ref, lines }) => ({
    ref,
    text: lines.join('\n').trim(),
  }))
}

/// The first block in `text` whose markdown has `needle`. Throws when no
/// block has it, so that a broken script stops with a clear message.
export function findBlock(text: string, needle: string): ResultBlock {
  const block = resultBlocks(text).find((b) => b.text.includes(needle))
  if (!block) throw new Error(`No block in the result has "${needle}".`)
  return block
}

/// The ref of the first block in `text` whose markdown has `needle`.
export function findRef(text: string, needle: string): string {
  return findBlock(text, needle).ref
}

/// The size in characters of the section of a heading in a result of
/// `get_outline`, such as 93 for `[b4] ## Usage (93 characters, 3 blocks)`.
/// It is at least 100, the smallest `max_chars` of `read_document`.
export function sectionSize(outline: string, heading: string): number {
  const { text } = findBlock(outline, heading)
  const size = /\((\d+) characters?/.exec(text)?.[1]
  if (!size) throw new Error(`The outline has no size for "${heading}".`)
  return Math.max(100, Number(size))
}
