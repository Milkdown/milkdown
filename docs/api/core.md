# @milkdown/core

The core module for milkdown.

# Editor

@Editor

@EditorStatus
@OnStatusChange

---

# Config

Slices to set before the editor is created, in `editor.config`.
The editor reads each of them once.

@defaultValueCtx
@DefaultValue
@rootCtx
@rootAttrsCtx
@editorViewOptionsCtx
@editorStateOptionsCtx
@remarkStringifyOptionsCtx
@preserveSourceCtx

---

# Registries

Slices that plugins add their items to. The composables of
`@milkdown/utils` write to them.

@nodesCtx
@marksCtx
@remarkPluginsCtx

@prosePluginsCtx
@inputRulesCtx
@nodeViewCtx
@markViewCtx

@pasteRulesCtx
@PasteRule

---

# Services

What the editor gives when it is ready. Read a service after the timer
of its step is done.

## Editor

@editorCtx
@editorViewCtx
@editorStateCtx
@rootDOMCtx
@schemaCtx

## Markdown

@remarkCtx
@parserCtx
@serializerCtx

@documentSerializerCtx
@DocumentSerializer

@sourceParserCtx
@SourceParser
@ParsedMarkdown

@getDoc

## Commands

@commandsCtx
@CommandManager
@createCmdKey

@CommandChain

## Keymap

@keymapCtx
@KeymapManager

---

# Boot

The steps that create the editor. Each step has a timer that is done
when the step is done, and a slice with the timers that the step waits
for.

## Config

@ConfigReady

## Init

@InitReady
@initTimerCtx

## Schema

@SchemaReady
@schemaTimerCtx

## Parser

@ParserReady
@parserTimerCtx

## Serializer

@SerializerReady
@serializerTimerCtx

## Commands

@CommandsReady
@commandsTimerCtx

## Keymap

@KeymapReady
@keymapTimerCtx

## Paste Rules

@PasteRulesReady
@pasteRulesTimerCtx

## EditorState

@EditorStateReady
@editorStateTimerCtx

## EditorView

@EditorViewReady
@editorViewTimerCtx

---

# Protocols

What plugins that do not know each other agree on.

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

## Markdown Source

@markdownSourceKey
@MarkdownSourceState
@MarkdownSourceMeta
