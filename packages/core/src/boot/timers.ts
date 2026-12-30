import type { TimerType } from '@milkdown/ctx'

import { createSlice, createTimer } from '@milkdown/ctx'

/// The timer which will be resolved when the config plugin is ready.
export const ConfigReady = createTimer('ConfigReady')

/// The timer which will be resolved when the init plugin is ready.
export const InitReady = createTimer('InitReady')

/// A slice that holds the timers to wait for before the plugin
/// runs. It defaults to `[ConfigReady]`.
export const initTimerCtx = createSlice([] as TimerType[], 'initTimer')

/// The timer which will be resolved when the schema plugin is ready.
export const SchemaReady = createTimer('SchemaReady')

/// A slice that holds the timers to wait for before the plugin
/// runs. It defaults to `[InitReady]`.
export const schemaTimerCtx = createSlice([] as TimerType[], 'schemaTimer')

/// The timer which will be resolved when the parser plugin is ready.
export const ParserReady = createTimer('ParserReady')

/// A slice that holds the timers to wait for before the plugin
/// runs. It defaults to `[SchemaReady]`.
export const parserTimerCtx = createSlice([] as TimerType[], 'parserTimer')

/// The timer which will be resolved when the serializer plugin is ready.
export const SerializerReady = createTimer('SerializerReady')

/// A slice that holds the timers to wait for before the plugin
/// runs. It defaults to `[SchemaReady]`.
export const serializerTimerCtx = createSlice(
  [] as TimerType[],
  'serializerTimer'
)

/// The timer which will be resolved when the commands plugin is ready.
export const CommandsReady = createTimer('CommandsReady')

/// A slice that holds the timers to wait for before the plugin
/// runs. It defaults to `[SchemaReady]`.
export const commandsTimerCtx = createSlice([SchemaReady], 'commandsTimer')

/// The timer which will be resolved when the keymap plugin is ready.
export const KeymapReady = createTimer('KeymapReady')

/// A slice that holds the timers to wait for before the plugin
/// runs. It defaults to `[SchemaReady]`.
export const keymapTimerCtx = createSlice([SchemaReady], 'keymapTimer')

/// The timer which will be resolved when the paste rule plugin is ready.
export const PasteRulesReady = createTimer('PasteRuleReady')

/// A slice that holds the timers to wait for before the paste rule
/// plugin runs. It defaults to `[SchemaReady]`.
export const pasteRulesTimerCtx = createSlice([SchemaReady], 'pasteRuleTimer')

/// The timer which will be resolved when the editor state plugin is ready.
export const EditorStateReady = createTimer('EditorStateReady')

/// A slice that holds the timers to wait for before the plugin runs. It
/// defaults to `[ParserReady, SerializerReady, CommandsReady]`.
export const editorStateTimerCtx = createSlice(
  [] as TimerType[],
  'editorStateTimer'
)

/// The timer which will be resolved when the editor view plugin is ready.
export const EditorViewReady = createTimer('EditorViewReady')

/// A slice that holds the timers to wait for before the plugin
/// runs. It defaults to `[EditorStateReady]`.
export const editorViewTimerCtx = createSlice(
  [] as TimerType[],
  'editorViewTimer'
)
