import type { Transaction } from '@milkdown/prose/state'

// Why this is a protocol: the code that dispatches a transaction, such as
// `plugin-collab` or `setMarkdown`, names where it came from, and plugins
// such as `plugin-listener` and `plugin-diff` read the name. It is a meta
// key, two strings and a pure function. A transaction without the meta
// is handled as before.

/// The key of the transaction meta that names where a transaction came
/// from. The value is a string chosen by whoever dispatches the
/// transaction, such as `'agent'`. The values of `remoteOrigin` and
/// `historyOrigin` have a meaning for plugins. A transaction without it
/// has no origin: typing, commands and plugins dispatch transactions like
/// that.
///
/// The plugins of core do not set it and do not read it.
/// `setMarkdown` from `@milkdown/utils` sets it, and
/// `@milkdown/plugin-listener` reports it to its listeners. The listener
/// plugin counts a transaction that a plugin appended for the origin of
/// the transaction that set the chain off, unless the appended
/// transaction names an origin itself.
///
/// ```typescript
/// view.dispatch(tr.setMeta(transactionOriginMeta, 'agent'))
/// const origin = tr.getMeta(transactionOriginMeta) as string | undefined
/// ```
export const transactionOriginMeta = 'milkdown$origin'

/// The origin of a change that comes from a shared document and not from
/// this editor, such as a change of another peer that a collaboration
/// binding applies to the editor. The shared document already has the
/// change. It is a value of `transactionOriginMeta`.
export const remoteOrigin = 'remote'

/// The origin of an undo or a redo that does not come from
/// `prosemirror-history`, such as the undo of a collaboration binding. It
/// is a value of `transactionOriginMeta`.
export const historyOrigin = 'history'

/// Whether a change that the shared document already has set off the chain
/// of `tr`: the origin of `tr` is `remoteOrigin` or `historyOrigin`, or a
/// plugin appended `tr` after such a transaction.
///
/// A plugin that repairs the document must not append a change after such
/// a transaction, and must not dispatch one from a view update that
/// follows it:
///
/// - After a remote change, each peer adds the same repair, so the shared
///   document gets it once for each peer. The repair of one peer also comes
///   back to the peer that types, where it breaks the composition of an
///   input method.
/// - After an undo, the repair is a new change, so it clears the redo
///   stack.
///
/// The peer that makes a change repairs it in the same update. Content that
/// no editor made, such as a template or the content that a server writes,
/// stays as it is until a local change.
///
/// ```typescript
/// appendTransaction: (trs, oldState, newState) => {
///   if (trs.some(isSyncedChain)) return
///   // ...
/// }
/// ```
export function isSyncedChain(tr: Transaction): boolean {
  const root: Transaction = tr.getMeta('appendedTransaction') ?? tr
  const origin = root.getMeta(transactionOriginMeta)
  return origin === remoteOrigin || origin === historyOrigin
}
