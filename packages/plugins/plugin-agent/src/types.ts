import type { Node } from '@milkdown/prose/model'
import type { EditorState, Transaction } from '@milkdown/prose/state'

/// The configuration of the agent plugin.
export interface AgentConfig {
  /// A map of node type names to the attrs that do not count as content.
  /// A change of only these attrs does not increase the rev of a block.
  /// The comparison skips these attrs at each level of a block, for
  /// example in a heading inside a blockquote.
  ignoreAttrs?: Record<string, string[]>
  /// The maximum number of characters that one read tool returns, such
  /// as one call of `read_document`. The default is 20000. A session
  /// reads this value when you create it.
  maxReadChars?: number
  /// The maximum number of characters that one write tool call can
  /// write: `new_text` of `edit_block`, or `markdown` of
  /// `replace_blocks` and `insert_blocks`. The default is 20000. A
  /// session reads this value when you create it.
  maxWriteChars?: number
  /// The adapter to the undo history of the editor. A session calls it
  /// for each change of the agent, so that each change is one undo
  /// step. Without an adapter, the history of the editor groups the
  /// changes of the agent as it groups all other transactions. Use
  /// `proseHistoryAdapter` with `@milkdown/plugin-history`. A session
  /// reads this value when you create it.
  history?: AgentHistory
  /// The permission hook. A session calls it before each tool call, with
  /// the tool and the raw input of the model. When it returns `false`,
  /// the call does not run and its result is a `denied` error. Use it for
  /// a read-only mode or to ask the user for each call. A session reads
  /// this value at each call. When the hook throws, the call throws the
  /// same error.
  canUse?: (tool: AgentTool, input: unknown) => boolean | Promise<boolean>
}

/// The reference of one top-level block of the document.
export interface BlockRefEntry {
  /// The ID of the block, such as `b12`. Between its create and its
  /// destroy, an editor never gives the same ID to two blocks, also after
  /// a block is deleted. An editor that is created again starts at `b1`
  /// again, so do not keep an ID across a destroy.
  readonly ref: string
  /// The revision of the block. It starts at 0. It increases by 1 each
  /// time the content of the block changes.
  readonly rev: number
}

/// A block reference that points to a block of the current document.
export interface ResolvedBlockRef {
  /// The index of the block in the children of the doc node.
  readonly index: number
  /// The position before the block.
  readonly pos: number
  /// The block node.
  readonly node: Node
  /// The revision of the block. See `BlockRefEntry.rev`.
  readonly rev: number
}

/// A minimal JSON Schema type for the input of a tool. It has only the
/// keywords that the tools of this package use.
export interface JSONSchema {
  type?: 'object' | 'array' | 'string' | 'number' | 'integer' | 'boolean'
  description?: string
  properties?: Record<string, JSONSchema>
  required?: string[]
  additionalProperties?: boolean
  items?: JSONSchema
  enum?: (string | number | boolean)[]
  minimum?: number
  maximum?: number
  minLength?: number
  maxLength?: number
  default?: unknown
}

/// The code of a failed tool call.
///
/// - `invalid_input`: the input does not match the schema of the tool.
/// - `unknown_tool`: no tool of the session has this name.
/// - `unknown_block`: no block of the document has this ref.
/// - `no_match`: the text to replace is not in the block.
/// - `ambiguous_match`: the text to replace is in the block more than once.
/// - `stale`: the block changed after the agent read it.
/// - `parse_failed`: the markdown is not valid for this position.
/// - `editor_locked`: the editor does not accept changes now, for
///   example during a review of changes or while text streams into it.
/// - `denied`: `agentConfig.canUse` did not allow the call.
/// - `aborted`: the signal of the call was aborted.
/// - `session_closed`: the session is disposed, or its editor is destroyed.
/// - `internal_error`: the tool threw an error, for example the serializer
///   of a node. The message has the message of the error.
export type AgentErrorCode =
  | 'invalid_input'
  | 'unknown_tool'
  | 'unknown_block'
  | 'no_match'
  | 'ambiguous_match'
  | 'stale'
  | 'parse_failed'
  | 'editor_locked'
  | 'denied'
  | 'aborted'
  | 'session_closed'
  | 'internal_error'

/// The result of a tool call. A failure is a result, not a thrown error,
/// so that the model can read the message and correct the call.
export type AgentToolResult =
  | { ok: true; content: string }
  | { ok: false; error: { code: AgentErrorCode; message: string } }

/// The options of one tool call.
export interface AgentToolCallOptions {
  /// When the signal is aborted before the call runs, the result is an
  /// `aborted` error.
  signal?: AbortSignal
}

/// A tool that an agent can call. The model sees only `name`,
/// `description` and `inputSchema`, and the text of each result.
export interface AgentTool<Input = unknown> {
  /// The name of the tool, such as `read_document`.
  readonly name: string
  /// The text that tells the model what the tool does.
  readonly description: string
  /// The JSON Schema of the input. Its `type` is always `object`.
  readonly inputSchema: JSONSchema
  /// `true` when the tool does not change the document.
  readonly readOnly: boolean
  /// Run the tool. It does not throw for a bad input, an aborted signal,
  /// or an error in the tool. It returns an error result. It runs the
  /// same checks as `AgentSession.call`. Only an error of
  /// `agentConfig.canUse` rejects the promise.
  readonly execute: (
    input: Input,
    options?: AgentToolCallOptions | null
  ) => Promise<AgentToolResult>
}

/// An adapter between an agent session and the undo history of the
/// editor. For each change of the agent, the session calls `beginWrite`
/// with the transaction of the change, dispatches the transaction that
/// it returns, then calls `endWrite` with the state after the change.
/// When the editor does not apply the change, for example because a
/// plugin filters it out, the session does not call `endWrite`. The
/// session calls `beginWrite` before the editor checks the change, so
/// a side effect of `beginWrite`, such as `stopCapturing` of Yjs, also
/// happens for a change that the editor does not apply.
///
/// For `prosemirror-history`, `beginWrite` closes the history on the
/// transaction of the change, and `endWrite` returns a transaction that
/// only closes the history. See `proseHistoryAdapter`. For the undo
/// manager of Yjs, call `undoManager.stopCapturing()` in each method,
/// return the transaction from `beginWrite` and nothing from
/// `endWrite`.
export interface AgentHistory {
  /// Prepare the transaction of a change of the agent, so that the
  /// change does not join the undo step of an earlier change. Return the
  /// transaction to dispatch. When it returns nothing, the session
  /// dispatches `tr`.
  readonly beginWrite?: (tr: Transaction) => Transaction | void
  /// End the undo step of the change, so that the next change, also one
  /// of the user, does not join it. `state` is the state after the
  /// change. When it returns a transaction, the session dispatches it.
  /// This transaction must not change the document.
  readonly endWrite?: (state: EditorState) => Transaction | null | void
}

/// The options of `createAgentSession`.
export interface AgentSessionOptions {
  /// How the tools change the document. `'direct'`: each write tool
  /// changes the document at once, with one transaction for each call.
  /// This is the only mode now.
  mode: 'direct'
}

/// The tools of an agent for one editor. Get one with
/// `editor.action(createAgentSession({ mode: 'direct' }))`.
export interface AgentSession {
  /// The tools of the session. Give them to the model.
  readonly tools: readonly AgentTool[]
  /// Run the tool with the name `name`. Use it when the model loop is
  /// not in the browser and the host sends each tool call to the browser.
  /// It does not throw for an unknown name, a bad input, an aborted
  /// signal, or an error in the tool. It returns an error result. Only an
  /// error of `agentConfig.canUse` rejects the promise.
  call: (
    name: string,
    input: unknown,
    options?: AgentToolCallOptions | null
  ) => Promise<AgentToolResult>
  /// Close the session. After this call, each tool call returns a
  /// `session_closed` error, and you can create a new session for the
  /// editor. A second call does nothing.
  dispose: () => void
}
