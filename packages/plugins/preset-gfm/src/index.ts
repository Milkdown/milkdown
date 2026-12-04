import {
  commands,
  inputRules,
  keymap,
  markInputRules,
  pasteRules,
  plugins,
  schema,
} from './composed'

export * from './node'
export * from './mark'
export * from './plugin'
export * from './composed'
export * from './format'

/// The GFM preset, includes all the plugins.
export const gfm = [
  schema,
  inputRules,
  pasteRules,
  markInputRules,
  keymap,
  commands,
  plugins,
].flat()
