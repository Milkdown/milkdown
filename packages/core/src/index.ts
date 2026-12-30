// The editor.
export type {
  DescribedPlugin,
  EditorDescription,
  InspectedPlugin,
  InspectedSlice,
  InspectedTimer,
  InspectEvent,
  Inspection,
  OnStatusChange,
} from './editor'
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
  leadingProsePluginsCtx,
  marksCtx,
  markViewCtx,
  nodesCtx,
  nodeViewCtx,
  pasteRulesCtx,
  prosePluginsCtx,
  suppressedProsePluginsCtx,
  remarkPluginsCtx,
} from './registry'

// Services: what the editor gives when it is ready.
export type {
  Cmd,
  CmdKey,
  CommandChain,
  EditorStateManager,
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
  editorStateManagerCtx,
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

// Boot: the steps that create the editor, and their timers.
// Each step is a plugin. `Editor` loads them. They are public for a host
// that loads the steps itself.
export {
  commands,
  config,
  editorState,
  editorView,
  init,
  keymap,
  noEditorView,
  parser,
  pasteRule,
  schema,
  serializer,
} from './boot'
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

// The types of the markdown source that the slices above use.
export type {
  DocumentSerializer,
  MarkdownSourceState,
} from '@milkdown/transformer'
