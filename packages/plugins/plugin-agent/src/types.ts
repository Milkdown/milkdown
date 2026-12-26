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
  /// reads this value when you create it. A session in the `'review'`
  /// mode does not use it, because its changes do not go to the editor.
  history?: AgentHistory
  /// The permission hook. A session calls it before each tool call, with
  /// the tool and the raw input of the model. When it returns `false`,
  /// the call does not run and its result is a `denied` error. Use it for
  /// a read-only mode or to ask the user for each call. A session reads
  /// this value at each call. When the hook throws, the call throws the
  /// same error.
  canUse?: (tool: AgentTool, input: unknown) => boolean | Promise<boolean>
  /// The write hook. A session calls it before each change of a write
  /// tool of this package, with the document before and after the
  /// change. See `AgentWrite`. Return a reason to refuse the change:
  /// then the document does not change, and the result is a `refused`
  /// error with the reason for the model. Return `undefined` to allow
  /// the change.
  ///
  /// The session calls it after the input checks, after the `stale`
  /// check, and after the read-only check of the `'direct'` mode, in the
  /// same synchronous step as the change. It does not call it for a
  /// write that changes nothing, or for the `dispatch` of a host tool.
  /// The hook must be synchronous, and it must not change the editor or
  /// the session, for example with `view.dispatch` or
  /// `AgentSession.discard`. When it throws, returns a promise, returns a
  /// value that is not a string with text or `undefined`, or changes the
  /// document of the write, the change does not happen, the result is an
  /// `internal_error`, and the session reports the error with
  /// `console.error`. The result has the message of the error, as for an
  /// error of a host tool, so the model sees this message. Do not put
  /// data that the model must not see in the message of an error that
  /// the hook throws. A session reads this value at each write.
  ///
  /// The hook sees only the changes of the agent. It is not a security
  /// boundary.
  checkWrite?: (write: AgentWrite) => string | undefined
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

/// One change of a write tool, for `agentConfig.checkWrite`.
///
/// In the `'direct'` mode, `before` is the document of the editor. In
/// the `'review'` mode, `before` and `after` are the working document:
/// the document of the editor with the pending changes of the agent,
/// because the agent changes this document. To check the document that
/// `AgentSession.commit` proposes, read `AgentSession.workingDoc` before
/// `commit`. See `AgentSession.workingDoc` for how the target of
/// `commit` comes from it.
export interface AgentWrite {
  /// The name of the write tool, such as `delete_blocks`.
  readonly tool: string
  /// The raw input of the model. It passed the input checks of the tool.
  readonly input: unknown
  /// The document before the change.
  readonly before: Node
  /// The document after the change.
  ///
  /// The new blocks have only the attrs that the Markdown parser gives.
  /// An attr that a plugin sets later is not set yet, for example the
  /// `id` of a heading, which a plugin view sets after the change. In the
  /// `'review'` mode, no plugin of the editor runs on the working
  /// document. Thus compare the content of the blocks, or attrs that come
  /// from the Markdown, such as the level of a heading. Do not compare
  /// the `id` of a heading. In the `'direct'` mode, plugins of the editor
  /// can change the document more when the editor applies the change,
  /// for example with `appendTransaction`.
  readonly after: Node
  /// The index of the first top-level block that the change replaces. It
  /// is the same in `before` and in `after`: the blocks before this index
  /// do not change.
  readonly index: number
  /// The number of top-level blocks of `before`, from `index`, that the
  /// change replaces or deletes: `before.child(index)` to
  /// `before.child(index + removed - 1)`. It is 0 for an insert.
  readonly removed: number
  /// The number of top-level blocks of `after`, from `index`, that take
  /// their place: `after.child(index)` to `after.child(index + added -
  /// 1)`. It is 0 for a delete. A document must have one block, so a
  /// delete of all blocks adds one empty block: `removed` is the number
  /// of blocks of `before`, and `added` is 1. The blocks after the range
  /// do not change.
  readonly added: number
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
///   In the `'direct'` mode, each write returns it while the editor is
///   read-only (`view.editable` is `false`). In the `'review'` mode,
///   each tool returns it while a diff review is active. To refuse a
///   change of the agent with a reason for the model, use
///   `agentConfig.checkWrite`, not `filterTransaction` of a plugin.
/// - `denied`: `agentConfig.canUse` did not allow the call.
/// - `refused`: `agentConfig.checkWrite` refused the change. The
///   message has the reason of the host.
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
  | 'refused'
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
  /// Get the state that the tools of the session read and change. In the
  /// `'direct'` mode, it is the state of the editor. In the `'review'`
  /// mode, it is a state with the working document: the document of the
  /// editor with the pending changes of the agent. Make the transaction
  /// for `dispatch` from this state, in the same synchronous step.
  readonly getState: () => EditorState
  /// The state of `getState` before the session waited for
  /// `agentConfig.canUse`. The host allowed the call for this state.
  /// Without `canUse`, it is the state when `run` starts. The document
  /// can change while `canUse` waits, for example when the user types.
  /// A write tool can compare its target in this state and in the
  /// current state, for example the `rev` of a block with
  /// `resolveBlockRef`, and return a `stale` error when the target
  /// changed, as the write tools of this package do. Do not make a
  /// transaction from this state.
  readonly approvedState: EditorState
  /// Dispatch a change of the tool, as the write tools of this package
  /// do. Returns `false` when the editor did not accept the transaction,
  /// for example because the editor is locked during a review. Then the
  /// document did not change. Return an `editor_locked` error in this
  /// case, as the write tools of this package do.
  ///
  /// In the `'direct'` mode, the session dispatches the transaction to
  /// the editor, with the calls of `agentConfig.history` around it. Thus
  /// the change is one undo step. When the editor is read-only at the
  /// time of the call, `dispatch` returns `false` and does not dispatch.
  ///
  /// In the `'review'` mode, the change does not go to the editor. It
  /// becomes a pending change of the agent, as a change of a write tool
  /// of this package does. The transaction must start from the document
  /// of `getState`. Else `dispatch` throws a `RangeError`. Do not change
  /// the editor in another way, for example with `view.dispatch`: the
  /// agent would not see that change in the working document until it
  /// reads again, and `commit` would show it as a change to undo.
  ///
  /// When the change is in the document of `getState`, but an error
  /// occurred after it, for example in a plugin view or in
  /// `agentConfig.history`, `dispatch` does not throw. The change stays,
  /// so `dispatch` returns `true`, and the session writes the error to
  /// `console.error`. A model that gets an error result could make the
  /// change a second time. When an error occurs before the change,
  /// `dispatch` throws it, and the document did not change.
  ///
  /// `dispatch` does not call `agentConfig.checkWrite`. A tool that must
  /// follow the same rules calls the rule of the host in `run`, before
  /// `dispatch`, and returns a `refused` error with the reason.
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
  /// repeats the call. In the `'review'` mode, a pending change counts
  /// as a change.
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

/// How the write tools of a session change the document.
///
/// - `'direct'`: each call of a write tool changes the document of the
///   editor at once, with one transaction. In a read-only editor, a
///   write returns `editor_locked` and does not change the document.
/// - `'review'`: a write tool does not change the document of the
///   editor. The session keeps the change as a pending change, also in
///   a read-only editor. All tools
///   read and change the working document: the document of the editor
///   with the pending changes. The user and the peers of a
///   collaborative binding do not see the pending changes.
///   `AgentSession.commit` starts a diff review of them with
///   `@milkdown/plugin-diff`. This mode needs the diff plugin in the
///   editor.
export type AgentSessionMode = 'direct' | 'review'

/// The options of `createAgentSession`.
export interface AgentSessionOptions {
  /// How the tools change the document. See `AgentSessionMode`.
  mode: AgentSessionMode
}

/// A pending change of the agent in the `'review'` mode. The refs are
/// the refs that the agent knows.
export interface AgentPendingChange {
  /// The ref of the block of the editor right before the change now, or
  /// `null` at the start of the document. An insert goes after this
  /// block.
  readonly after: string | null
  /// The refs of the blocks of the editor that the change replaces or
  /// deletes, in document order. Empty for an insert.
  readonly replaces: readonly string[]
  /// The refs of the blocks that the change puts in their place, in
  /// document order. Empty for a delete. The session gives the refs as
  /// the editor does (see `alignBlockRefs`): a block that the agent
  /// changes in place keeps its ref, and a new block gets a new ref. When
  /// one write changes blocks and also adds or removes blocks in the same
  /// range, the old and the new blocks make pairs in order, so a ref can
  /// go to another block of the range. For example, a write that puts a
  /// new paragraph before a changed block can give the ref of that block
  /// to the paragraph.
  readonly blocks: readonly string[]
}

/// The result of `AgentSession.commit`.
///
/// - `review`: the diff review started. `changes` are the changes in it.
///   A pending change that the review does not show, for example one
///   that changes only an attr in `diffConfig.ignoreAttrs` or deletes an
///   empty block at the end that the diff plugin ignores, is not in the
///   review. The session drops it when the review starts. It is not in
///   `changes` and not in the `AgentReviewResult`, and the next tool
///   result that the model reads tells the agent that the change was not
///   applied.
/// - `empty`: there was nothing to commit. In the `'direct'` mode, the
///   result is always `empty`. When the review shows none of the pending
///   changes, also when they cancel each other out, no review starts. Then the session drops the pending
///   changes, the next tool result tells the agent, and the result is
///   also `empty`.
/// - `busy`: a diff review is already active, also one that a plugin view
///   started when it saw the transaction of `commit`. The pending
///   changes stay.
/// - `locked`: the editor is read-only, or it did not accept the
///   transaction that starts the review, for example while a stream is
///   active or because another plugin locks the editor, or the diff
///   plugin did not start the review, which happens only when
///   `diffConfig` changed after the editor started. The pending changes
///   stay. Call `commit` again when the editor is editable again, or
///   when the stream ended.
export type AgentCommitResult =
  | {
      readonly status: 'review'
      readonly changes: readonly AgentPendingChange[]
    }
  | { readonly status: 'empty' }
  | { readonly status: 'busy' }
  | { readonly status: 'locked' }

/// What a review did with one change of the agent.
export interface AgentReviewedChange extends AgentPendingChange {
  /// - `accepted`: the place of the change has the blocks that the review
  ///   proposed there.
  /// - `rejected`: the place of the change has the blocks of the editor
  ///   from before the change.
  /// - `partial`: the place has other blocks, for example when the user
  ///   accepted only a part of the change, or another person changed the
  ///   blocks during the review.
  /// - `unknown`: the place of the change is not in the document now,
  ///   because a block of the editor around it was deleted or the
  ///   document was replaced. Nothing is known about the change.
  ///
  /// The session compares with the signature of the diff plugin: the
  /// attrs of `diffConfig.ignoreAttrs` do not count. When the document
  /// after the review is the target of the review, each change is
  /// `accepted`, and when it is the document from before the review,
  /// each change is `rejected`. Else the session compares the blocks
  /// between the two blocks of the editor around the change. See
  /// `AgentReviewResult`.
  readonly status: 'accepted' | 'rejected' | 'partial' | 'unknown'
  /// The refs of the blocks at the place of the change after the review,
  /// in document order. A block that the agent inserted has a new ref
  /// now. Empty for the status `unknown`.
  readonly refs: readonly string[]
}

/// The result of a diff review that `AgentSession.commit` started.
export interface AgentReviewResult {
  /// - `resolved`: the user ended the review with a command of the diff
  ///   plugin, such as accept all, reject all, the last accept or reject
  ///   of a chunk, or `clearDiffReviewCmd`.
  /// - `interrupted`: something else ended the review, for example a
  ///   remote change that conflicts with the review, a remote change
  ///   after a reject (see `onReviewInvalidated` in `diffConfig`), a new
  ///   diff review that other code starts in its place, or a new editor
  ///   state such as one from `replaceAll(markdown, true)`.
  readonly end: 'resolved' | 'interrupted'
  /// One item for each change of the review, in document order.
  readonly changes: readonly AgentReviewedChange[]
}

/// The events of an `AgentSession`, with the argument of each listener.
///
/// The session never calls a listener inside a tool call, a dispatch or
/// a command. It queues the event and sends it in a microtask, so a
/// listener can call each method of the session. Several changes in one
/// task give one `change` event with the value at the time of the
/// event. When a listener throws, the session reports the error with
/// `console.error` and calls the other listeners.
export interface AgentSessionEvents {
  /// The pending changes changed: after a write, after a change of
  /// another person drops or moves a pending change, after `commit` and
  /// after `discard`. The argument is the value of `pending` when the
  /// event comes. The session does not send an event with the same value
  /// as the last event.
  change: readonly AgentPendingChange[]
  /// A diff review that `commit` started ended.
  review: AgentReviewResult
}

/// The tools of an agent for one editor. Get one with
/// `editor.action(createAgentSession({ mode: 'review' }))`.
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
  /// The pending changes of the agent, in document order. In the
  /// `'direct'` mode, and while a review that `commit` started is
  /// active, the list is empty. Reading it has no side effect.
  readonly pending: readonly AgentPendingChange[]
  /// `true` while the diff review that `commit` started is active. It is
  /// already `true` while the editor applies the transaction that starts
  /// the review, so a plugin view that sees the start of a review can
  /// tell that this session started it. It is `false` for a review that
  /// other code started, also one that takes the place of the review of
  /// the session, in the `'direct'` mode, and after `dispose`.
  /// Reading it has no side effect.
  ///
  /// The session knows its review by the number of starts of a diff
  /// review: each start command counts. A remote change that the diff
  /// plugin lets through (`diffConfig.isRemoteTransaction`) moves the
  /// target of the review, but it is the same review, so `reviewing`
  /// stays `true`, also when the change comes during the start.
  readonly reviewing: boolean
  /// The working document: the document that the tools of the session
  /// read and change. In the `'review'` mode, it is the document of the
  /// editor with the pending changes. The target of `commit` is the
  /// document that the editor has after the user accepts each change of
  /// the review from the document of the editor to this document
  /// without the pending changes that the review does not show
  /// (`computeAcceptedDoc` of `@milkdown/plugin-diff`). Where the review
  /// shows no difference, the target has the content of the editor: in
  /// an attr of `diffConfig.ignoreAttrs`, in an empty paragraph at the
  /// end, and in a block that differs from the editor only in attrs of
  /// `agentConfig.ignoreAttrs`. Thus each change that the user can
  /// accept is in this document. In the `'direct'` mode, and after
  /// `dispose`, it is the document of the editor.
  ///
  /// Reading it brings the working document up to date with the editor,
  /// as a tool call does. The value is a snapshot: a later change of the
  /// editor or of the session does not change it. To check the document
  /// before `commit`, read it, check it and call `commit` in the same
  /// synchronous step.
  readonly workingDoc: Node
  /// Start a diff review of the pending changes with
  /// `startDiffReviewFromDocCmd`. The target is the document that the
  /// editor has after the user accepts each change that the review
  /// shows: `computeAcceptedDoc` of `@milkdown/plugin-diff` for the
  /// document of the editor and the working document without the
  /// pending changes that the review does not show. Accept all gives
  /// this document. In most cases the accept of each chunk and an accept
  /// after a reject give it too. See the known limits of
  /// `computeAcceptedDoc`. A pending change is in the review when the
  /// target without it shows other changes. Call it when the agent loop
  /// ends. The function is synchronous.
  ///
  /// When an error occurs after the review started, for example in a
  /// plugin view, `commit` writes the error to `console.error` and
  /// returns `review`, because the review is in the editor. When an error
  /// occurs before the start, `commit` throws it, and the pending changes
  /// stay. When a plugin view ends the review, or starts another review,
  /// while the review starts, `commit` returns `review`, and the session
  /// sends the `review` event of its review.
  ///
  /// While the review is active, each tool call returns an
  /// `editor_locked` error. When the review ends, the session sends a
  /// `review` event, and continues with no pending changes. A read
  /// record of the agent stays valid for each block that has the content
  /// that the agent saw, with the attrs of `agentConfig.ignoreAttrs`.
  ///
  /// An accept of the review changes the document. Thus in a read-only
  /// editor, no review starts: `commit` returns `locked` and keeps the
  /// pending changes. A review that is active when the editor becomes
  /// read-only stays active.
  ///
  /// In the `'direct'` mode, it does nothing and returns `empty`.
  commit: () => AgentCommitResult
  /// Drop all pending changes. The next tool result that the model reads
  /// tells the agent: each result but `aborted` and `session_closed`. A
  /// model often does not read an `aborted` result, so the notice waits
  /// for the next result. It does not end an active diff review. In the
  /// `'direct'` mode, it does nothing.
  discard: () => void
  /// Listen to an event of the session. Returns a function that removes
  /// the listener. Events come in a microtask. See
  /// `AgentSessionEvents`. In the `'direct'` mode, no event comes.
  on: <E extends keyof AgentSessionEvents>(
    event: E,
    listener: (value: AgentSessionEvents[E]) => void
  ) => () => void
  /// Close the session and drop the pending changes. After this call,
  /// each tool call returns a `session_closed` error, and you can create
  /// a new session for the editor. A second call does nothing. An active
  /// diff review stays in the editor, and no `review` event comes.
  dispose: () => void
}
