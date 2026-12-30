// A protocol is what plugins that do not know each other agree on.
//
// A new item goes in this directory only when all of these are true:
//
// 1. Two plugins or more that do not depend on each other need it to
//    work together.
// 2. It is a type, a slice, a meta key or a pure function. It does not
//    have the implementation of one of the plugins.
// 3. Without a plugin that uses it, the editor works as before.
//
// Each file says at its top why it is here.

export type { EditorHistory, HistoryGroup, HistoryLock } from './editor-history'
export { createHistoryLock, editorHistoryCtx } from './editor-history'
export type { MarkdownSourceMeta } from './markdown-source'
export { markdownSourceKey } from './markdown-source'
export {
  historyOrigin,
  isSyncedChain,
  remoteOrigin,
  transactionOriginMeta,
} from './transaction-origin'
