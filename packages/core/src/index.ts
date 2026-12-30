// The editor.
export type { OnStatusChange } from './editor'
export { Editor, EditorStatus } from './editor'
export type { Config } from './boot'

// Config: slices to set before the editor is created. The editor reads
// each of them once.
export type { DefaultValue } from './config'
export {
  defaultValueCtx,
  editorStateOptionsCtx,
  editorViewOptionsCtx,
  preserveSourceCtx,
  remarkStringifyOptionsCtx,
  rootAttrsCtx,
  rootCtx,
} from './config'

// Registries: slices that plugins add their items to.
export type { PasteRule } from './registry'
export {
  inputRulesCtx,
  marksCtx,
  markViewCtx,
  nodesCtx,
  nodeViewCtx,
  pasteRulesCtx,
  prosePluginsCtx,
  remarkPluginsCtx,
} from './registry'

// Services: what the editor gives when it is ready.
export type {
  Cmd,
  CmdKey,
  CommandChain,
  DocumentSerializer,
  KeymapItem,
  KeymapKey,
  ParsedMarkdown,
  SourceParser,
} from './service'
export {
  CommandManager,
  commandsCtx,
  createCmdKey,
  documentSerializerCtx,
  editorCtx,
  editorStateCtx,
  editorViewCtx,
  getDoc,
  keymapCtx,
  KeymapManager,
  parserCtx,
  remarkCtx,
  rootDOMCtx,
  schemaCtx,
  serializerCtx,
  sourceParserCtx,
} from './service'

// Boot: the timers of the steps that create the editor.
export {
  CommandsReady,
  commandsTimerCtx,
  ConfigReady,
  EditorStateReady,
  editorStateTimerCtx,
  EditorViewReady,
  editorViewTimerCtx,
  InitReady,
  initTimerCtx,
  KeymapReady,
  keymapTimerCtx,
  ParserReady,
  parserTimerCtx,
  PasteRulesReady,
  pasteRulesTimerCtx,
  SchemaReady,
  schemaTimerCtx,
  SerializerReady,
  serializerTimerCtx,
} from './boot/timers'

// Protocols: what plugins that do not know each other agree on.
export type {
  EditorHistory,
  HistoryGroup,
  HistoryLock,
  MarkdownSourceMeta,
  MarkdownSourceState,
} from './protocol'
export {
  createHistoryLock,
  editorHistoryCtx,
  historyOrigin,
  isSyncedChain,
  markdownSourceKey,
  remoteOrigin,
  transactionOriginMeta,
} from './protocol'
