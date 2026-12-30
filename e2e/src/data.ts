import { crepe } from './crepe'
import { crepeAgent } from './crepe-agent'
import { crepeCollab } from './crepe-collab'
import { crepeDiff } from './crepe-diff'
import { crepeEmoji } from './crepe-emoji'
import { crepeFrontmatter } from './crepe-frontmatter'
import { crepeMdx } from './crepe-mdx'
import { crepeMermaid } from './crepe-mermaid'
import { crepeStreaming } from './crepe-streaming'
import { crepeTopBar } from './crepe-top-bar'
import { imageBlock } from './image-block'
import { multiEditor } from './multi-editor'
import { automd } from './plugin-automd'
import { frontmatter } from './plugin-frontmatter'
import { listener } from './plugin-listener'
import { mdx } from './plugin-mdx'
import { commonmark } from './preset-commonmark'
import { gfm } from './preset-gfm'

export const cases: { title: string; link: string }[] = [
  commonmark,
  gfm,
  multiEditor,
  listener,
  automd,
  mdx,
  frontmatter,
  crepe,
  crepeAgent,
  crepeCollab,
  crepeDiff,
  crepeEmoji,
  crepeFrontmatter,
  crepeMdx,
  crepeMermaid,
  crepeStreaming,
  crepeTopBar,
  imageBlock,
]
