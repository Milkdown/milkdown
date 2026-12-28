# @milkdown/core

The core module for milkdown.

# Editor

@Editor

@EditorStatus
@OnStatusChange

---

# Internal Plugins

## Config

@config

### Timer

@ConfigReady

## Init

@init

### Timer

@InitReady

### Slice

@initTimerCtx

@editorCtx
@prosePluginsCtx
@inputRulesCtx
@nodeViewCtx
@markViewCtx

@remarkPluginsCtx
@remarkCtx
@remarkStringifyOptionsCtx

## Schema

@schema

### Timer

@SchemaReady

### Slice

@schemaTimerCtx

@nodesCtx
@marksCtx
@schemaCtx

## Parser

@parser

### Timer

@ParserReady

### Slice

@parserTimerCtx

@parserCtx

## Serializer

@serializer

### Timer

@SerializerReady

### Slice

@serializerTimerCtx

@serializerCtx

@documentSerializerCtx
@DocumentSerializer

## Markdown Source

@preserveSourceCtx
@markdownSourceKey
@MarkdownSourceState
@MarkdownSourceMeta

@sourceParserCtx
@SourceParser
@ParsedMarkdown

## Undo History

@editorHistoryCtx
@EditorHistory
@HistoryGroup
@createHistoryLock
@HistoryLock

## Transaction Origin

@transactionOriginMeta
@remoteOrigin
@historyOrigin
@isSyncedChain

## Commands

@commands
@CommandManager
@createCmdKey

@CommandChain

### Timer

@CommandsReady

### Slice

@commandsTimerCtx

@commandsCtx

## Keymap

@keymap
@KeymapManager

### Timer

@KeymapReady

### Slice

@keymapTimerCtx

@keymapCtx

## Paste Rules

@pasteRule

### Timer

@PasteRulesReady

### Slice

@pasteRulesTimerCtx

@pasteRulesCtx
@PasteRule

## EditorState

@editorState

### Timer

@EditorStateReady

### Slice

@editorStateTimerCtx

@editorStateCtx
@editorStateOptionsCtx

## EditorView

@editorView

### Timer

@EditorViewReady

### Ctx

@editorViewTimerCtx

@defaultValueCtx
@rootCtx
@rootDOMCtx
@rootAttrsCtx

@editorViewCtx
@editorViewOptionsCtx
