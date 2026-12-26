import type { Ctx } from '@milkdown/ctx'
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
  /// Change the list of tools of a session. The builder has the tools of
  /// this package. The callback can remove tools, and add tools of the
  /// host. See `AgentToolsBuilder`. A session calls the callback once,
  /// when you create it. The callback must be synchronous. When it
  /// throws, or returns a promise, `createAgentSession` throws, and no
  /// session starts. When the callback opens a session on the same
  /// editor, `createAgentSession` throws the error for an active
  /// session, and the other session stays active.
  buildTools?: (builder: AgentToolsBuilder) => void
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

/// The name of a JSON type in a JSON Schema.
export type JSONSchemaTypeName =
  | 'object'
  | 'array'
  | 'string'
  | 'number'
  | 'integer'
  | 'boolean'
  | 'null'

/// A JSON Schema for the input of a tool. It names the keywords that the
/// tools of this package use. The index signature accepts each other
/// keyword with any value, such as `anyOf`, `format`, `$defs` or
/// `default`, also `default: null`. Thus a host can use a schema from a
/// schema generator. The session does not read these keywords. It gives
/// them to the model as they are.
export interface JSONSchema {
  type?: JSONSchemaTypeName | JSONSchemaTypeName[]
  description?: string
  properties?: Record<string, JSONSchema>
  required?: string[]
  additionalProperties?: boolean | JSONSchema
  items?: JSONSchema
  enum?: (string | number | boolean | null)[]
  minimum?: number
  maximum?: number
  minLength?: number
  maxLength?: number
  [keyword: string]: unknown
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

/// The name and the kind of a tool in an `AgentToolsBuilder`.
export interface AgentToolInfo {
  /// The name of the tool, such as `read_document`.
  readonly name: string
  /// `true` when the tool does not change the document.
  readonly readOnly: boolean
}

/// What the `run` function of a host tool gets for one call.
export interface AgentToolRunContext {
  /// The context of the editor. Use it to get the editor view, the
  /// parser, the serializer and other slices.
  readonly ctx: Ctx
  /// The signal of the call. The session checks it before `run`. A tool
  /// that waits, for example for an upload, can check it again.
  readonly signal?: AbortSignal
  /// The editor state before the session waited for
  /// `agentConfig.canUse`. The host allowed the call for this state.
  /// Without `canUse`, it is the state when `run` starts. The document
  /// can change while `canUse` waits, for example when the user types.
  /// A write tool can compare its target in this state and in the
  /// current state, for example the `rev` of a block with
  /// `resolveBlockRef`, and return a `stale` error when the target
  /// changed, as the write tools of this package do. Do not make a
  /// transaction from this state.
  readonly approvedState: EditorState
  /// Dispatch a change of the tool, with the calls of
  /// `agentConfig.history` around it, as the write tools of this package
  /// do. Thus the change is one undo step. Returns `false` when the
  /// editor did not accept the transaction, for example because the
  /// editor is locked during a review. Then the document did not change.
  ///
  /// When the editor applied the change, but an error occurred after
  /// it, for example in a plugin view or in `agentConfig.history`,
  /// `dispatch` does not throw. The change stays in the document, so
  /// `dispatch` returns `true`, and the session writes the error to
  /// `console.error`. A model that gets an error result could make the
  /// change a second time. When an error occurs before the change,
  /// `dispatch` throws it, and the document did not change.
  ///
  /// Each call gets its own `dispatch`. It throws, and does not change
  /// the document, in these cases: the tool has `readOnly: true`, the
  /// session is not active, for example after `dispose`, or `run` of
  /// this call has returned or thrown. A throw inside `run` makes the
  /// result of the call an `internal_error`. Thus a tool that waits, for
  /// example for an upload, cannot change the document after the session
  /// closes. Do not keep `dispatch` for later.
  ///
  /// Use `dispatch` only inside `run`, before `run` returns or its
  /// promise settles. A call from a callback that runs later is not
  /// supported: it can throw, or it can still apply in the same tick as
  /// the end of the call, for example in a reaction that `run` adds to
  /// its own promise.
  readonly dispatch: (tr: Transaction) => boolean
}

/// A tool of the host. Add it with `AgentToolsBuilder.add`. The session
/// makes an `AgentTool` from it: the model sees `name`, `description`
/// and `inputSchema`, and each call runs the same checks as a tool of
/// this package before `run`.
export interface AgentToolDefinition {
  /// The name of the tool. It must match `^[a-zA-Z0-9_-]{1,64}$`, which
  /// all supported providers accept. It must be different from the names
  /// of the other tools of the session.
  readonly name: string
  /// The text that tells the model what the tool does and when to use
  /// it.
  readonly description: string
  /// The JSON Schema of the input. Its `type` must be `object`. The
  /// session keeps the object, so do not change it after `add`.
  readonly inputSchema: JSONSchema
  /// `true` when the tool does not change the document. This is a claim
  /// of the host. The session does not check what `run` does. It only
  /// makes `dispatch` throw, and gives the value to the model, to
  /// `canUse` and to the provider helpers, such as `readOnlyHint` of
  /// MCP. A read-only tool that changes the document in another way,
  /// for example with `view.dispatch`, is a bug of the host.
  readonly readOnly: boolean
  /// Run the tool. `input` is the raw input of the model. The session
  /// does not check it against `inputSchema`, so check it in `run`, and
  /// return an `invalid_input` error for a bad input. Return a failure
  /// as an error result, so that the model can correct the call. When
  /// `run` throws or rejects, the result of the call is an
  /// `internal_error` with the message of the error. When `dispatch`
  /// applied a change in this call before the error, the message also
  /// tells the model that the document changed, so that it does not
  /// make the change again. When `run` returns an error result after
  /// such a change, the session keeps its code and message, and adds a
  /// sentence that tells the model to read the document again before it
  /// repeats the call.
  readonly run: (
    input: unknown,
    context: AgentToolRunContext
  ) => AgentToolResult | Promise<AgentToolResult>
}

/// Changes the list of tools of a session in `agentConfig.buildTools`.
/// The builder starts with the tools of this package, in the order of
/// `AgentSession.tools`. `add`, `remove` and `filter` return the
/// builder, so that you can chain the calls. Use the builder only in the
/// callback. After the callback, each method throws.
///
/// The descriptions and the error messages of the tools of this package
/// name other tools of this package. For example, `replace_blocks` tells
/// the model to read the blocks with `read_document` first,
/// `read_document` tells it to call `get_outline` first, and the
/// `unknown_block` error names both. Keep `get_outline` and
/// `read_document` when you keep other tools of this package.
export interface AgentToolsBuilder {
  /// Add a tool of the host after the other tools. Throws a `TypeError`
  /// when the definition is not valid, or when a tool with the same name
  /// is in the list.
  add: (tool: AgentToolDefinition) => AgentToolsBuilder
  /// Remove the tool with the name `name`. When no tool has this name,
  /// the call does nothing.
  remove: (name: string) => AgentToolsBuilder
  /// Keep only the tools for which `predicate` returns `true`.
  filter: (predicate: (tool: AgentToolInfo) => boolean) => AgentToolsBuilder
  /// `true` when a tool with the name `name` is in the list.
  has: (name: string) => boolean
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
  /// The tools of the session. Give them to the model. The list and each
  /// tool are frozen.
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
