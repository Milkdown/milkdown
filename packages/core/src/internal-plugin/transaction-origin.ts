/// The key of the transaction meta that names where a transaction came
/// from. The value is a string chosen by whoever dispatches the
/// transaction, such as `'agent'` or `'remote'`. A transaction without it
/// has no origin: typing, commands and plugins dispatch transactions like
/// that.
///
/// Core only defines the key. It does not set it and does not read it.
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
