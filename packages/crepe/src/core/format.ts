import type { MilkdownPlugin } from '@milkdown/kit/ctx'

import { withoutGroups } from '@milkdown/kit/utils'

/// A node or a mark of markdown that the editor can be made without, with
/// the `exclude` option of the builder. The document, the paragraph, the
/// text and the lists are in every editor.
export type CrepeFormat =
  | 'Heading'
  | 'Blockquote'
  | 'CodeBlock'
  | 'Hr'
  | 'Image'
  | 'Html'
  | 'Hardbreak'
  | 'Strong'
  | 'Emphasis'
  | 'InlineCode'
  | 'Link'
  | 'Strikethrough'
  | 'Table'
  | 'Footnote'

// A record, so that it has every format of the type and no other name.
const formats: Readonly<Record<CrepeFormat, true>> = {
  Heading: true,
  Blockquote: true,
  CodeBlock: true,
  Hr: true,
  Image: true,
  Html: true,
  Hardbreak: true,
  Strong: true,
  Emphasis: true,
  InlineCode: true,
  Link: true,
  Strikethrough: true,
  Table: true,
  Footnote: true,
}

/// @internal
/// The formats to leave out, checked. A name that is no format throws, so
/// that a misspelled name, or a node that every editor needs, does not
/// pass unnoticed.
export function resolveExclude(
  exclude: readonly CrepeFormat[] = []
): ReadonlySet<CrepeFormat> {
  const unknown = exclude.filter((format) => !Object.hasOwn(formats, format))
  if (unknown.length)
    throw new Error(
      `[Crepe]: ${unknown.map((x) => `"${x}"`).join(', ')} cannot be excluded.`
    )
  return new Set(exclude)
}

/// @internal
/// A preset without the plugins of the excluded formats. Each format is
/// the `meta.group` of its plugins, and is in one of the presets.
export function withoutFormats(
  preset: readonly MilkdownPlugin[],
  exclude: ReadonlySet<CrepeFormat>
): readonly MilkdownPlugin[] {
  const groups = new Set(preset.map((plugin) => plugin.meta?.group))
  const found = [...exclude].filter((format) => groups.has(format))
  return found.length ? withoutGroups(preset, ...found) : preset
}
