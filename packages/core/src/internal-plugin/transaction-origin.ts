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
