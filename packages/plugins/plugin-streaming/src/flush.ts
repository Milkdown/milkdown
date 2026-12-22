import type { Ctx } from '@milkdown/ctx'
import type { Node, ResolvedPos } from '@milkdown/prose/model'
import type { Transaction } from '@milkdown/prose/state'

import { parserCtx } from '@milkdown/core'
import { computeDocDiff } from '@milkdown/prose'
import { Fragment, Slice } from '@milkdown/prose/model'

import type { InsertStrategy, StreamingState } from './types'

import { streamingConfig } from './streaming-config'

// ---------------------------------------------------------------------------
// Replace-mode flush (full-doc diff)
// ---------------------------------------------------------------------------

/// A range of the current doc, `fromA` to `toA`, and the range of the
/// parsed doc, `fromB` to `toB`, that takes its place.
interface ChangeRange {
  fromA: number
  toA: number
  fromB: number
  toB: number
}

/// Join the changes that touch into one range. The changes must be in
/// the order of the doc, as `computeDocDiff` gives them.
///
/// The flush applies each range with its own replace, from the last to
/// the first, so the positions of the earlier ranges stay correct. A
/// replace thus sees the content before it as it is in the current doc,
/// not as it is in the parsed doc. A node that the schema allows only
/// after some siblings, or with no sibling before it, such as a node
/// that must be the first child of the doc, can then be at a place that
/// does not allow it: the blocks before it go only with an earlier
/// change, which applies later. `tr.replace` fits the node to that place
/// and can change its type. A block can thus lose its type and its
/// markup when a block before it changes in the same flush.
///
/// Two changes that touch have no unchanged content between them, in
/// both docs. One replace of the joined range puts each node at the
/// place that it has in the parsed doc.
function joinTouching(changes: readonly ChangeRange[]): ChangeRange[] {
  const ranges: ChangeRange[] = []
  for (const { fromA, toA, fromB, toB } of changes) {
    const last = ranges[ranges.length - 1]
    if (last && last.toA === fromA && last.toB === fromB) {
      last.toA = toA
      last.toB = toB
    } else {
      ranges.push({ fromA, toA, fromB, toB })
    }
  }
  return ranges
}

/// Parse a markdown buffer and apply the diff against the current doc.
/// Returns the updated transaction and the parsed doc (if successful).
///
/// The changes that touch apply as one replace. See `joinTouching`.
export function flushBuffer(
  ctx: Ctx,
  tr: Transaction,
  buffer: string
): { tr: Transaction; newDoc: Node | null } {
  const parser = ctx.get(parserCtx)
  const newDoc = tryParse(parser, buffer)
  if (!newDoc) return { tr, newDoc: null }

  const config = ctx.get(streamingConfig.key)
  const ignoreAttrs = config.ignoreAttrs
  const changes = computeDocDiff(
    tr.doc,
    newDoc,
    ignoreAttrs ? { ignoreAttrs } : undefined
  )
  const ranges = joinTouching(changes)
  for (let i = ranges.length - 1; i >= 0; i--) {
    const range = ranges[i]!
    const newContent = newDoc.slice(range.fromB, range.toB)
    tr = tr.replace(range.fromA, range.toA, newContent)
  }

  return { tr, newDoc }
}

// ---------------------------------------------------------------------------
// Insert-mode strategy resolver
// ---------------------------------------------------------------------------

/// Default strategy resolver. Determines how streamed content is inserted
/// based on the cursor position. Can be overridden via `streamingConfig`.
///
/// - Code block → plain text, keeping newlines
/// - Table cell → plain text, collapsing newlines
/// - Other textblock, such as a paragraph, a heading, a list item or a
///   blockquote → split-block
/// - Between blocks, at depth 0 → full block parse
export function defaultInsertStrategy(resolved: ResolvedPos): InsertStrategy {
  if (resolved.parent.type.spec.code) {
    return { type: 'plain-text', preserveNewlines: true }
  }

  for (let d = resolved.depth; d > 0; d--) {
    if (resolved.node(d).type.name === 'table') {
      return { type: 'plain-text', preserveNewlines: false }
    }
  }

  if (resolved.depth >= 1) {
    return { type: 'split-block' }
  }

  return { type: 'block' }
}

// ---------------------------------------------------------------------------
// Insert-mode flush
// ---------------------------------------------------------------------------

/// Strip trailing empty paragraph from parser output content.
function stripTrailingEmptyParagraph(content: Fragment): Fragment {
  if (content.childCount === 0) return content
  const last = content.lastChild!
  if (last.type.name === 'paragraph' && last.content.size === 0) {
    return content.cut(0, content.size - last.nodeSize)
  }
  return content
}

/// Options for `flushBufferInsert`.
export interface FlushInsertOptions {
  buffer: string
  insertPos: number
  currentEndPos: number
}

type InsertResult = { tr: Transaction; applied: boolean; insertEndPos: number }

/// Parse a markdown buffer and insert it at a specific position.
/// Uses the configured `insertStrategy` resolver to determine how content
/// is inserted based on the cursor position.
export function flushBufferInsert(
  ctx: Ctx,
  tr: Transaction,
  options: FlushInsertOptions
): InsertResult {
  const { insertPos, currentEndPos } = options
  // Normalize CRLF/CR to LF to avoid stray \r in inserted content
  const buffer = options.buffer.replace(/\r\n?/g, '\n')
  if (!buffer) return { tr, applied: false, insertEndPos: currentEndPos }

  // Clamp positions to valid document range
  const docSize = tr.doc.content.size
  const clampedPos = Math.max(0, Math.min(insertPos, docSize))
  const clampedEnd = Math.max(clampedPos, Math.min(currentEndPos, docSize))

  const resolved = tr.doc.resolve(clampedPos)
  const config = ctx.get(streamingConfig.key)
  const resolveStrategy = config.insertStrategy ?? defaultInsertStrategy
  const strategy = resolveStrategy(resolved)

  const args: ApplyArgs = {
    ctx,
    tr,
    buffer,
    from: clampedPos,
    to: clampedEnd,
    resolved,
  }

  switch (strategy.type) {
    case 'plain-text':
      return applyPlainText(args, strategy.preserveNewlines ?? false)
    case 'split-block':
      return applySplitBlock(args)
    case 'block':
      return applyBlock(args)
  }
}

// ---------------------------------------------------------------------------
// Strategy implementations
// ---------------------------------------------------------------------------

/// Shared arguments for strategy apply functions.
interface ApplyArgs {
  ctx: Ctx
  tr: Transaction
  buffer: string
  from: number
  to: number
  resolved: ResolvedPos
}

/// Insert buffer as plain text.
function applyPlainText(
  { tr, buffer, from, to }: ApplyArgs,
  preserveNewlines: boolean
): InsertResult {
  const textContent = preserveNewlines ? buffer : buffer.replace(/\n/g, ' ')
  const textNode = tr.doc.type.schema.text(textContent)
  tr = tr.replaceWith(from, to, textNode)
  return { tr, applied: true, insertEndPos: from + textContent.length }
}

/// Patterns that could trigger inline markdown parsing into marks, non-text
/// nodes, or text that differs from the raw source:
/// - `*`, `_` emphasis / strong
/// - `~` strikethrough (GFM)
/// - `` ` `` inline code
/// - `[` links / images (`]` is omitted because any valid link/image starts
///   with `[`, so checking the opener is enough)
/// - `\` escape
/// - `<` autolinks (`<https://...>`, `<a@b.com>`) and raw HTML
/// - `https://`, `www.`, `x@x` GFM autolink literals (`https://a.com`,
///   `www.a.com`, `a@b.com`) have no bracket or angle bracket, so they need
///   their own triggers
/// - `&` + entity start character references (`&amp;`, `&#35;`)
///
/// The set covers the syntax that a remark plugin adds, not only CommonMark and
/// GFM. A missing pattern makes the fast path return the raw string, so the
/// construct streams in as literal text and never reaches the parser. Some
/// plugin syntax carries trigger characters that are too common in prose for an
/// unconditional test, such as inline math and an emoji shortcode. Those run
/// only when the schema has the matching node. See `hasInlineMarkdownSyntax`.
const INLINE_MARKDOWN_TOKENS =
  /[*_~`[\\<]|https?:\/\/|www\.|[\w.+-]@\w|&[a-zA-Z#]/

/// `remark-math` inline span, for schemas with a `math_inline` node
/// (`@milkdown/crepe`'s latex feature). Deliberately stricter than
/// `remark-math` itself, which pairs a `$` with the next `$` on the line
/// even across prose like `$5 and $10`: here the opener must not be
/// followed by whitespace, and the closer must not be preceded by
/// whitespace nor followed by a digit. Streamed text about prices
/// (`$5 ($6 with tax)`), env vars (`$PATH and $HOME`) or shell arguments
/// (`$1 $2`) keeps the fast path instead of collapsing into a math atom
/// mid-stream, while `$a^2 + b^2 = c^2$` reaches the parser.
const INLINE_MATH_SPAN = /\$(?!\s)(?:[^$\n]*[^\s$])?\$(?!\d)/

/// `:shortcode:` for schemas with an `emoji` node
/// (`@milkdown/plugin-emoji`).
const EMOJI_SHORTCODE = /:[\w+-]+:/

/// Decide whether a line can contain inline markdown syntax and needs
/// the full parser. Base tokens always run. A schema-gated pattern runs
/// only when the schema has the matching node. An editor without that
/// node pays no parse cost, and its prose keeps the literal meaning.
function hasInlineMarkdownSyntax(
  schema: Node['type']['schema'],
  text: string
): boolean {
  if (INLINE_MARKDOWN_TOKENS.test(text)) return true
  if (schema.nodes.math_inline && INLINE_MATH_SPAN.test(text)) return true
  if (schema.nodes.emoji && EMOJI_SHORTCODE.test(text)) return true
  return false
}

/// `parser` throws when a remark plugin emits an mdast node that no
/// schema runner matches (e.g. `remark-math` registered without a math
/// node schema). A streamed buffer must never let that throw escape the
/// flush loop: the streaming state would stay active and its
/// `filterTransaction` would keep rejecting user edits, so parse
/// failures degrade to `null` and the callers fall back to raw text.
function tryParse(
  parser: (text: string) => Node | null | undefined,
  text: string
): Node | null {
  try {
    return parser(text) ?? null
  } catch {
    return null
  }
}

/// Whether `content` can take the place of the children of `parent` from
/// `from` to `to`, both child indices. The children before and after
/// must stay valid. The end of `parent` does not need to be valid,
/// because a replace can fill it, as it fills an empty doc with a paragraph.
function fitsIn(
  parent: Node,
  from: number,
  to: number,
  content: Fragment
): boolean {
  const match = parent
    .contentMatchAt(from)
    .matchFragment(content)
    ?.matchFragment(parent.content, to)
  return match?.fillBefore(Fragment.empty, true) != null
}

/// Parse `text` into blocks for the children of `parent` from `from` to
/// `to`, both child indices. It returns `null` when the parser fails.
///
/// The parser reads the text as a whole document. A construct that only
/// the first line of a document can start, such as a frontmatter, can
/// thus make a node that the schema does not allow at the insert point.
/// `tr.replace` would then fit that node to the place, and the node can
/// lose its type and its markup. When the parsed blocks do not fit, the
/// text is parsed again after a blank line. A blank line does not change
/// how CommonMark reads the blocks after it, but the text then does not
/// start the document. The text so gets the meaning that it has at this
/// place of the document, as when the whole document is loaded. When the
/// second result does not fit either, the first one stays.
///
/// The second parse runs only when the first result does not fit. A
/// buffer that fits costs one parse, as before.
function parseBlocks(
  ctx: Ctx,
  text: string,
  parent: Node,
  from: number,
  to: number
): Fragment | null {
  const parser = ctx.get(parserCtx)
  const parsed = tryParse(parser, text)
  if (!parsed) return null
  const content = stripTrailingEmptyParagraph(parsed.content)
  if (fitsIn(parent, from, to, content)) return content

  const after = tryParse(parser, `\n${text}`)
  if (!after) return content
  const next = stripTrailingEmptyParagraph(after.content)
  return fitsIn(parent, from, to, next) ? next : content
}

/// Parse a single markdown line and return its inline content (text
/// nodes with marks, links, etc.) for merging into a textblock. Falls
/// back to the original string when:
/// - the text contains no markdown-relevant syntax. This is the fast
///   path. An insert-mode flush reparses the current line on every
///   throttled flush, so plain prose must not pay for a full parse.
/// - the line parses as a non-paragraph block: a heading (`# **bold**`),
///   code block, etc. is also a textblock but extracting its content
///   would silently drop the block marker (`# `, indent, ...) from the
///   streamed text
/// - the parser fails (see `tryParse`)
///
/// A line that parses as a paragraph keeps the parsed content as it is,
/// including a text-only result. An entity reference such as `&amp;` and
/// an escape such as `\*` then render with their final meaning, instead
/// of flipping between raw and decoded with the rest of the line.
function parseInlineContent(
  ctx: Ctx,
  schema: Node['type']['schema'],
  text: string
): Fragment {
  if (!text) return Fragment.empty
  if (!hasInlineMarkdownSyntax(schema, text)) {
    return Fragment.from(schema.text(text))
  }
  const parser = ctx.get(parserCtx)
  const parsed = tryParse(parser, text)
  const firstBlock = parsed?.firstChild
  if (firstBlock?.type.name !== 'paragraph' || firstBlock.content.size === 0) {
    return Fragment.from(schema.text(text))
  }
  // CommonMark strips leading indentation and trailing spaces/tabs from
  // a paragraph line, and the parsed inline content never keeps them.
  // For mid-paragraph inserts that loss visibly concatenates words
  // (` **bold**` after `foo` renders as `foo**bold**`), so re-attach
  // exactly what CommonMark strips: ASCII spaces and tabs at the edges.
  // Only those two. Non-ASCII whitespace such as U+3000 survives the
  // parse and must stay unique. A line indented far enough to become an
  // indented code block never reaches this point, because the
  // non-paragraph fallback above catches it. The stripped edges are
  // therefore always safe to restore.
  let content = firstBlock.content
  const leading = /^[ \t]+/.exec(text)?.[0]
  if (leading) {
    content = Fragment.from(schema.text(leading)).append(content)
  }
  const trailing = /[ \t]+$/.exec(text)?.[0]
  if (trailing) {
    content = content.append(Fragment.from(schema.text(trailing)))
  }
  return content
}

/// Split buffer at first newline: first line merges as inline markdown
/// (preserving bold/italic/links/etc.) into the current block, remaining
/// lines are parsed as markdown blocks inserted after the enclosing
/// top-level ancestor via a Slice with openStart = depth.
function applySplitBlock({
  ctx,
  tr,
  buffer,
  from,
  to,
  resolved,
}: ApplyArgs): InsertResult {
  const schema = tr.doc.type.schema
  const firstNewline = buffer.indexOf('\n')

  // A single line parses as inline markdown, which keeps a mark and a
  // link alive.
  if (firstNewline < 0) {
    const inlineContent = parseInlineContent(ctx, schema, buffer)
    tr = tr.replaceWith(from, to, inlineContent)
    return { tr, applied: true, insertEndPos: from + inlineContent.size }
  }

  const inlinePart = buffer.substring(0, firstNewline)
  const blockPart = buffer.substring(firstNewline + 1)

  // The blocks go into the doc after the top-level ancestor. A custom
  // resolver can give this strategy between the children of the doc,
  // where there is no such ancestor.
  const index = resolved.index(0) + (resolved.depth === 0 ? 0 : 1)
  const blockContent =
    (blockPart.trim() && parseBlocks(ctx, blockPart, tr.doc, index, index)) ||
    Fragment.empty

  // If block part didn't parse to anything, fall back to inline-only.
  if (blockContent.childCount === 0) {
    const inlineContent = parseInlineContent(
      ctx,
      schema,
      buffer.replace(/\n/g, ' ')
    )
    tr = tr.replaceWith(from, to, inlineContent)
    return { tr, applied: true, insertEndPos: from + inlineContent.size }
  }

  // Build a Slice that bridges from the current nesting depth to top level.
  // Wrap the inline content in matching parent nodes so ProseMirror can
  // merge it with the existing structure via openStart.
  const depth = resolved.depth
  let innerContent: Fragment = parseInlineContent(ctx, schema, inlinePart)

  for (let d = depth; d > 0; d--) {
    innerContent = Fragment.from(resolved.node(d).copy(innerContent))
  }

  const fullContent = innerContent.append(blockContent)
  const slice = new Slice(fullContent, depth, 0)

  // If `to` lands exactly at the end of the enclosing parent's inline
  // content, extend it past the parent's close so the slice's
  // `openEnd: 0` matches the right-boundary depth. Without this,
  // ProseMirror has to reconcile a depth mismatch (right boundary at
  // depth N vs slice ending at depth 0) which, for multi-block
  // replacements covering the whole inline content, silently drops the
  // next sibling block.
  // `depth > 0` guard: the default strategy resolver only returns
  // `split-block` for depth >= 1, but a custom `streamingConfig.insertStrategy`
  // could request `split-block` at depth 0, where `resolvedTo.after(0)`
  // would throw.
  const docSize = tr.doc.content.size
  const resolvedTo = tr.doc.resolve(Math.min(to, docSize))
  let actualTo = to
  if (
    depth > 0 &&
    resolvedTo.depth === depth &&
    resolvedTo.parentOffset === resolvedTo.parent.content.size
  ) {
    actualTo = resolvedTo.after(depth)
  }

  tr = tr.replace(from, actualTo, slice)

  // Subtract depth because the open nodes merge into existing structure
  const insertedSize = fullContent.size - depth
  return { tr, applied: true, insertEndPos: from + insertedSize }
}

/// Parse entire buffer as markdown and insert as top-level blocks.
function applyBlock({
  ctx,
  tr,
  buffer,
  from,
  to,
  resolved,
}: ApplyArgs): InsertResult {
  // The default resolver gives this strategy only between the children
  // of the doc, so `from` and `to` have the same parent.
  const $to = tr.doc.resolve(to)
  const content = parseBlocks(
    ctx,
    buffer,
    resolved.parent,
    resolved.index(),
    $to.parent === resolved.parent ? $to.index() : resolved.index()
  )
  if (!content) return { tr, applied: false, insertEndPos: to }
  if (content.size === 0) return { tr, applied: false, insertEndPos: to }

  // The replace can add a block to make the parent valid, such as a
  // paragraph after a node that cannot end the doc. The end of the range
  // comes from the size change, so the next flush replaces that block
  // too and does not leave it after the stream.
  const sizeBefore = tr.doc.content.size
  tr = tr.replace(from, to, new Slice(content, 0, 0))
  const insertEndPos = to + tr.doc.content.size - sizeBefore
  return { tr, applied: true, insertEndPos }
}

// ---------------------------------------------------------------------------
// Unified flush entry point
// ---------------------------------------------------------------------------

/// Result of `performFlush`.
export interface FlushResult {
  tr: Transaction
  newDoc: Node | null
  /// Updated insert end position (only set in insert mode).
  insertEndPos?: number
}

/// Perform a flush for both insert mode and replace mode. The throttled
/// loop of the flush controller calls it, and `endStreamingCmd` calls it
/// for the final flush.
export function performFlush(
  ctx: Ctx,
  tr: Transaction,
  streamingState: StreamingState
): FlushResult {
  if (streamingState.insertPos != null) {
    const insertPos = streamingState.insertPos
    const result = flushBufferInsert(ctx, tr, {
      buffer: streamingState.buffer,
      insertPos,
      currentEndPos: streamingState.insertEndPos ?? insertPos,
    })
    return {
      tr: result.tr,
      newDoc: result.applied ? result.tr.doc : null,
      insertEndPos: result.insertEndPos,
    }
  }
  return flushBuffer(ctx, tr, streamingState.buffer)
}
