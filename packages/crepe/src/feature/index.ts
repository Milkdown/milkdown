import type { AIFeatureConfig } from './ai'
import type { BlockEditFeatureConfig } from './block-edit'
import type { CodeMirrorFeatureConfig } from './code-mirror'
import type { CommentFeatureConfig } from './comment'
import type { CursorFeatureConfig } from './cursor'
import type { EmojiFeatureConfig } from './emoji'
import type { FrontmatterFeatureConfig } from './frontmatter'
import type { ImageBlockFeatureConfig } from './image-block'
import type { LatexFeatureConfig } from './latex'
import type { LinkTooltipFeatureConfig } from './link-tooltip'
import type { ListItemFeatureConfig } from './list-item'
import type { MdxFeatureConfig } from './mdx'
import type { MermaidFeatureConfig } from './mermaid'
import type { PlaceholderFeatureConfig } from './placeholder'
import type { TableFeatureConfig } from './table'
import type { ToolbarFeatureConfig } from './toolbar'
import type { TopBarFeatureConfig } from './top-bar'

/// The crepe editor feature flags.
/// Most features are enabled by default, also `Frontmatter`; `TopBar`,
/// `AI`, `Mdx`, `Mermaid`, `Emoji` and `Comment` are opt-in.
/// See `defaultFeatures` for the per-flag default.
export enum CrepeFeature {
  /// Syntax highlighting and editing for a code block, with language
  /// support, theme customization and preview.
  CodeMirror = 'code-mirror',

  /// Support for a bullet list, an ordered list and a todo list, with
  /// customizable icons and formatting.
  ListItem = 'list-item',

  /// Link editing and preview, with a customizable tooltip, edit and
  /// remove actions, and copy support.
  LinkTooltip = 'link-tooltip',

  /// A drop cursor and a gap cursor for better content placement.
  Cursor = 'cursor',

  /// Image upload and management, with resizing, captions and support
  /// for both an inline image and a block image.
  ImageBlock = 'image-block',

  /// Drag-and-drop block management and a slash command for quick
  /// content insertion.
  BlockEdit = 'block-edit',

  /// Formatting toolbar for selected text with customizable icons and actions.
  Toolbar = 'toolbar',

  /// Document or block level placeholders to guide users when content is empty.
  Placeholder = 'placeholder',

  /// Table editing with row and column management, alignment options and
  /// drag-and-drop support.
  Table = 'table',

  /// Mathematical formula support, with inline and block math rendered
  /// by KaTeX.
  Latex = 'latex',

  /// A fixed top toolbar with a heading selector, formatting buttons,
  /// insert actions and block commands.
  TopBar = 'top-bar',

  /// AI-assisted editing: streaming input, diff review and provider
  /// integration.
  AI = 'ai',

  /// MDX documents: JSX components, `import` and `export` statements and
  /// expressions, with a slash menu group for the components. It is
  /// opt-in, because MDX reads markdown in another way.
  Mdx = 'mdx',

  /// The frontmatter of a document: the YAML between the `---` fences at
  /// its start. It is kept as it is, and edited in CodeMirror when that
  /// feature is enabled too. It is on by default, because without it the
  /// editor reads the fences as thematic breaks and loses the
  /// frontmatter when it writes the document.
  Frontmatter = 'frontmatter',

  /// Diagrams in a `mermaid` code block, drawn by Mermaid. It is opt-in.
  /// Mermaid is large, so it is loaded at the first diagram, not with
  /// the editor.
  Mermaid = 'mermaid',

  /// Emoji shortcodes: `:smile:` becomes an emoji character when the
  /// editor reads markdown and when the user types it. A list of
  /// suggestions opens after a `:`. It is opt-in, because it also changes
  /// text such as `a:b:c`.
  Emoji = 'emoji',

  /// Comment threads on a range of text or on a node: a toolbar button,
  /// a mark on each range, and a popover with the comments of a thread.
  /// It is opt-in. The comments are not in the document or its markdown.
  Comment = 'comment',
}

export interface CrepeFeatureConfig {
  [CrepeFeature.Cursor]?: CursorFeatureConfig
  [CrepeFeature.ListItem]?: ListItemFeatureConfig
  [CrepeFeature.LinkTooltip]?: LinkTooltipFeatureConfig
  [CrepeFeature.ImageBlock]?: ImageBlockFeatureConfig
  [CrepeFeature.BlockEdit]?: BlockEditFeatureConfig
  [CrepeFeature.Placeholder]?: PlaceholderFeatureConfig
  [CrepeFeature.Toolbar]?: ToolbarFeatureConfig
  [CrepeFeature.CodeMirror]?: CodeMirrorFeatureConfig
  [CrepeFeature.Table]?: TableFeatureConfig
  [CrepeFeature.Latex]?: LatexFeatureConfig
  [CrepeFeature.TopBar]?: TopBarFeatureConfig
  [CrepeFeature.AI]?: AIFeatureConfig
  [CrepeFeature.Mdx]?: MdxFeatureConfig
  [CrepeFeature.Frontmatter]?: FrontmatterFeatureConfig
  [CrepeFeature.Mermaid]?: MermaidFeatureConfig
  [CrepeFeature.Emoji]?: EmojiFeatureConfig
  [CrepeFeature.Comment]?: CommentFeatureConfig
}

export const defaultFeatures: Record<CrepeFeature, boolean> = {
  [CrepeFeature.Cursor]: true,
  [CrepeFeature.ListItem]: true,
  [CrepeFeature.LinkTooltip]: true,
  [CrepeFeature.ImageBlock]: true,
  [CrepeFeature.BlockEdit]: true,
  [CrepeFeature.Placeholder]: true,
  [CrepeFeature.Toolbar]: true,
  [CrepeFeature.CodeMirror]: true,
  [CrepeFeature.Table]: true,
  [CrepeFeature.Latex]: true,
  [CrepeFeature.TopBar]: false,
  [CrepeFeature.AI]: false,
  [CrepeFeature.Mdx]: false,
  [CrepeFeature.Frontmatter]: true,
  [CrepeFeature.Mermaid]: false,
  [CrepeFeature.Emoji]: false,
  [CrepeFeature.Comment]: false,
}
