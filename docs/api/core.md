# @milkdown/core

The core module for milkdown.

# Editor

@Editor

@EditorStatus
@OnStatusChange

## Description

@EditorDescription
@DescribedPlugin

## Inspector

Call `editor.enableInspector()` before the create. Then `editor.inspect()`
gives what each plugin did with the ctx.

@Inspection
@InspectedPlugin
@InspectedSlice
@InspectedTimer
@InspectEvent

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

A step of the boot reads each registry one time. From then on the
registry is closed: see the table in [Boot](#boot). A plugin can always
take its own item out.

@nodesCtx
@marksCtx
@remarkPluginsCtx

@prosePluginsCtx
@leadingProsePluginsCtx
@suppressedProsePluginsCtx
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
@editorStateManagerCtx
@EditorStateManager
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

The steps that create the editor. Each step is a plugin, and `Editor`
loads all of them: do not give them to `editor.use`. They are public for
a host that loads the steps itself, in the place of `Editor`.

Each step has a timer that is done when the step is done, and a slice
with the timers that the step waits for.

A step reads its registries when it starts, and closes them. This is
what occurs when an item is added, or the order is changed, after that:

| Step        | Timer              | Registries that the step closes                              | A late change                    |
| ----------- | ------------------ | ------------------------------------------------------------ | -------------------------------- |
| Schema      | `SchemaReady`      | `nodesCtx`, `marksCtx`, `remarkPluginsCtx`                   | Throws in the code that makes it |
| EditorState | `EditorStateReady` | `leadingProsePluginsCtx`, `prosePluginsCtx`, `inputRulesCtx` | Goes into the state              |
| EditorView  | `EditorViewReady`  | `nodeViewCtx`, `markViewCtx`                                 | Goes into the view               |

A late change that the editor can use is applied in the next microtask,
one time for all the changes of that time. `pasteRulesCtx` is read for
each paste, so it is never closed.

A plugin that needs more time before a step adds its own timer to the
slice of that step, for example to `schemaTimerCtx`, in its setup.

The time that the configs take does not count for the timeout of a
timer.

## Config

@config
@Config
@ConfigReady

## Init

@init
@InitReady
@initTimerCtx

## Schema

@schema
@SchemaReady
@schemaTimerCtx

## Parser

@parser
@ParserReady
@parserTimerCtx

## Serializer

@serializer
@SerializerReady
@serializerTimerCtx

## Commands

@commands
@CommandsReady
@commandsTimerCtx

## Keymap

@keymap
@KeymapReady
@keymapTimerCtx

## Paste Rules

@pasteRule
@PasteRulesReady
@pasteRulesTimerCtx

## EditorState

@editorState
@EditorStateReady
@editorStateTimerCtx

## EditorView

@editorView
@noEditorView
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
