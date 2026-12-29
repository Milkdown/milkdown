import type { Ctx, MilkdownPlugin, TimerType } from '@milkdown/ctx'
import type { Node } from '@milkdown/prose/model'
import type {
  MarkdownSource,
  SerializedDocument,
  SerializedSegments,
  Serializer,
  SourceBlock,
} from '@milkdown/transformer'

import { createSlice, createTimer } from '@milkdown/ctx'
import { ctxCallOutOfScope } from '@milkdown/exception'
import { preserveSource, SerializerState } from '@milkdown/transformer'

import type { ParsedSources } from '../__internal__'
import type { MarkdownSourceState } from './markdown-source'

import { parsedSourcesCtx, withMeta } from '../__internal__'
import { remarkCtx } from './atoms'
import { parserCtx } from './parser'
import { SchemaReady, schemaCtx } from './schema'

/// The timer which will be resolved when the serializer plugin is ready.
export const SerializerReady = createTimer('SerializerReady')

/// A slice that holds the timers to wait for before the plugin
/// runs. It defaults to `[SchemaReady]`.
export const serializerTimerCtx = createSlice(
  [] as TimerType[],
  'serializerTimer'
)

const outOfScope = (() => {
  throw ctxCallOutOfScope()
}) as Serializer

/// A slice which contains the serializer.
export const serializerCtx = createSlice<Serializer, 'serializer'>(
  outOfScope,
  'serializer'
)

/// The serializer of a whole document. It takes the document and the
/// markdown sources of the editor state that the document belongs to.
/// Without sources it writes what the serializer in `serializerCtx` writes.
export type DocumentSerializer = (
  doc: Node,
  sources?: MarkdownSourceState | null
) => string

/// A slice which contains the document serializer. `getMarkdown` and the
/// `markdownUpdated` listener use it to serialize the whole document.
///
/// When the document still has the content of one of its markdown sources,
/// the document serializer gives the text of that source back, byte for
/// byte. When the document was edited, it serializes the blocks that
/// changed and keeps the text that every other block had in the source.
/// It only keeps a text that still reads the same in its new place, and
/// it writes the whole document with the serializer in `serializerCtx`
/// when that slice was replaced.
///
/// ```typescript
/// const { state } = ctx.get(editorViewCtx)
/// const serialize = ctx.get(documentSerializerCtx)
/// const markdown = serialize(state.doc, markdownSourceKey.getState(state))
/// ```
export const documentSerializerCtx = createSlice<
  DocumentSerializer,
  'documentSerializer'
>(outOfScope, 'documentSerializer')

type Segmenter = (doc: Node) => SerializedDocument

/// What the serializer writes for the document of a source.
interface Normalized {
  serializer: Serializer
  markdown: string
  segments: SerializedSegments | null
}

/// What the document serializer gave for a document, and what it gave it
/// for.
interface Result {
  serializer: Serializer
  parser: unknown
  current: MarkdownSource | null
  previous: MarkdownSource | null
  revision: number
  output: string
}

// The last place that is known. The places are in the order of the text.
function lastPlace(places: readonly (SourceBlock | null)[]) {
  for (let index = places.length - 1; index >= 0; index--) {
    const place = places[index]
    if (place) return place
  }
  return undefined
}

// The top-level nodes of a document that wrote nothing. Without the
// nodes of the segments nobody knows which they are.
function silentNodes(doc: Node, segments: SerializedSegments | null) {
  if (!segments?.nodes) return []

  const writers = new Set(segments.nodes)
  const silent: Node[] = []
  doc.forEach((node) => {
    if (!writers.has(node)) silent.push(node)
  })
  return silent
}

// Whether each node of `wanted` has a node of its own in `given` with the
// same content.
function hasEach(given: readonly Node[], wanted: readonly Node[]) {
  const left = [...given]
  return wanted.every((node) => {
    const at = left.findIndex((other) => other.eq(node))
    if (at < 0) return false
    left.splice(at, 1)
    return true
  })
}

// How many texts two lists have in common, counting a text as often as
// it is in both.
function overlap(a: readonly string[], b: readonly string[]) {
  const counts = new Map<string, number>()
  a.forEach((text) => counts.set(text, (counts.get(text) ?? 0) + 1))

  let common = 0
  b.forEach((text) => {
    const count = counts.get(text)
    if (!count) return
    counts.set(text, count - 1)
    common++
  })
  return common
}

function createDocumentSerializer(
  ctx: Ctx,
  defaultSerializer: Serializer,
  split: Segmenter
): DocumentSerializer {
  // Write a document once, and tell its blocks apart when that is
  // possible. Only the default serializer can do that: it leans on how
  // remark writes a root. A document that cannot be split is still
  // written here, so it is not written a second time, and the next
  // document is tried again. If the split throws, say so once and let the
  // serializer write the document.
  let warned = false
  const warn = (error: unknown) => {
    if (!warned)
      console.warn(
        '[milkdown] Cannot tell the blocks of the document apart. ' +
          'The whole document is serialized instead.',
        error
      )
    warned = true
  }
  const write = (serializer: Serializer, doc: Node): SerializedDocument => {
    if (serializer === defaultSerializer) {
      try {
        return split(doc)
      } catch (error) {
        warn(error)
      }
    }
    return { full: serializer(doc), segments: null }
  }

  // A document that serializes to the same text as the document of a
  // source has the content of the source. Comparing the documents would
  // not work: plugins change a document right after it loads, for example
  // to add an empty paragraph at the end.
  const normalized = new WeakMap<MarkdownSource, Normalized>()
  const normalize = (serializer: Serializer, source: MarkdownSource) => {
    const cached = normalized.get(source)
    if (cached?.serializer === serializer) return cached

    const { full: markdown, segments } = write(serializer, source.doc)
    const result: Normalized = { serializer, markdown, segments }
    normalized.set(source, result)
    return result
  }

  // The last result for a document. `getMarkdown` and the listener often
  // ask for the same document, and a document that was not edited is
  // asked for again and again. A document never changes, so with the same
  // serializer and the same sources the result is the same.
  const results = new WeakMap<Node, Result>()

  // Keep the text of the blocks that did not change. See `preserveSource`.
  const preserve = (
    source: MarkdownSource,
    base: SerializedSegments,
    current: SerializedSegments,
    serializer: Serializer
  ) => {
    const { nodes } = base
    const places = source.blocks
    if (!nodes || !places) return null

    // The serializer tells which node of the source document each text
    // was written for, and the parser tells where that node is in the
    // markdown. A node that wrote nothing has no text, for example an
    // empty paragraph at the end.
    const indexOf = new Map<Node, number>()
    source.doc.forEach((node, _offset, index) => indexOf.set(node, index))
    const blocks = nodes.map((node) => places[indexOf.get(node) ?? -1])
    // `undefined` is a node that is not in the document of the source.
    if (blocks.some((block) => block === undefined)) return null
    // A node that wrote nothing can still have text in the source. Only
    // at the end of the document is that text out of the way. Anywhere
    // else it is between two blocks, and keeping what is between them
    // would bring the node back after it was removed.
    const writers = new Set(nodes)
    let lastWriter = -1
    source.doc.forEach((node, _offset, index) => {
      if (writers.has(node)) lastWriter = index
    })
    for (let index = 0; index < lastWriter; index++)
      if (!writers.has(source.doc.child(index)) && places[index]) return null

    const indexes = new Map(nodes.map((node, index) => [node, index]))
    const currentNodes = current.nodes

    const parser = ctx.get(parserCtx)
    return preserveSource({
      source: source.source,
      blocks: blocks as (SourceBlock | null)[],
      detached: source.detached,
      tail: Math.max(
        lastPlace(places)?.to ?? 0,
        source.detached.at(-1)?.to ?? 0
      ),
      keys: base.keys,
      current,
      sameBlock: currentNodes
        ? (index) => indexes.get(currentNodes[index]!)
        : undefined,
      verify: (markdown, reused, rewritten) => {
        try {
          const parsed = parser(markdown)
          // Each reused text must give the node it gave in the source.
          // The serialized blocks are not checked: they are what the
          // serializer writes anyway. Only when they got other line
          // endings is the whole result compared below.
          if (!rewritten && parsed.childCount === reused.length)
            return reused.every(
              (index, at) => index == null || parsed.child(at).eq(nodes[index]!)
            )

          // A serialized block did not parse into one node. Compare what
          // both texts are after one more load and save.
          return serializer(parsed) === serializer(parser(current.full))
        } catch {
          return false
        }
      },
    })
  }

  return (doc, sources) => {
    // Read the slice on every call, so a serializer that a plugin replaced
    // or wrapped is the one that runs.
    const serializer = ctx.get(serializerCtx)
    if (!sources) return serializer(doc)

    const known = ctx.get(parsedSourcesCtx)
    const candidates = candidatesOf(doc, sources, known)
    if (candidates.length === 0) return serializer(doc)

    const untouched = candidates.find((source) => source.doc === doc)
    if (untouched) return untouched.source

    const { revision } = known
    // The parser checks a result, so a result is only good for the
    // parser it was checked with.
    const parser = ctx.get(parserCtx)
    const last = results.get(doc)
    if (
      last?.serializer === serializer &&
      last.parser === parser &&
      last.current === sources.current &&
      last.previous === sources.previous &&
      last.revision === revision
    )
      return last.output

    const remember = (output: string) => {
      const { current, previous } = sources
      results.set(doc, {
        serializer,
        parser,
        current,
        previous,
        revision,
        output,
      })
      return output
    }

    const { full: markdown, segments } = write(serializer, doc)
    const same = candidates.filter((source) => {
      const loaded = normalize(serializer, source)
      return (
        loaded.markdown === markdown &&
        // A node that writes nothing is not in the markdown, for example
        // an empty paragraph at the end. The source can have text for
        // such a node. The document must then still have that node, and
        // not just as many of them, or giving the source back would
        // bring the node back.
        hasEach(
          silentNodes(doc, segments),
          silentNodes(source.doc, loaded.segments)
        )
      )
    })
    if (same.length) return remember(closest(doc, same, known).source)
    if (!segments) return remember(markdown)

    // The key of a block is what the serializer writes for the block on
    // its own, and a handler of a plugin can fail on that. Without the
    // keys of the document there is nothing to match: the document is
    // already written, so give that. A source whose keys fail is left
    // out, and the other sources are still tried.
    const keysOf = (written: SerializedSegments) => {
      try {
        return written.keys
      } catch (error) {
        warn(error)
        return null
      }
    }
    const keys = keysOf(segments)
    if (!keys) return remember(markdown)

    // Start with the source that has more of the document. After an undo
    // of `replaceAll` that is the previous one, even when the current one
    // happens to share a block with the document.
    const ranked = candidates
      .map((source) => {
        const base = normalize(serializer, source).segments
        const baseKeys = base && keysOf(base)
        return { source, base, common: baseKeys ? overlap(baseKeys, keys) : 0 }
      })
      .sort((a, b) => b.common - a.common)

    for (const { source, base, common } of ranked) {
      if (!base || common === 0) continue

      const preserved = preserve(source, base, segments, serializer)
      if (preserved != null) return remember(preserved)
    }
    return remember(markdown)
  }
}

// The sources that the document can have the content of: the ones that
// the editor state names, and the ones that the nodes of the document
// came from. The nodes find a source that the state no longer names,
// for example after an undo of more than one `replaceAll`.
function candidatesOf(
  doc: Node,
  sources: MarkdownSourceState,
  known: ParsedSources
): MarkdownSource[] {
  const candidates = new Set<MarkdownSource>()
  if (sources.current) candidates.add(sources.current)
  if (sources.previous) candidates.add(sources.previous)
  doc.forEach((node) => {
    const source = known.get(node)
    if (source) candidates.add(source)
  })
  return [...candidates]
}

// Two sources can have the same content in another form, for example
// after `replaceAll` with a reformatted text. Take the one that more
// nodes of the document stand for. After an undo of `replaceAll` that is
// the source from before, and after `setMarkdownSource` it is the new one.
function closest(
  doc: Node,
  sources: MarkdownSource[],
  known: ParsedSources
): MarkdownSource {
  let best = sources[0]!
  if (sources.length === 1) return best

  const counts = new Map<MarkdownSource, number>()
  doc.forEach((node) => {
    const source = known.get(node)
    if (source) counts.set(source, (counts.get(source) ?? 0) + 1)
  })
  for (const source of sources)
    if ((counts.get(source) ?? 0) > (counts.get(best) ?? 0)) best = source
  return best
}

/// The serializer plugin.
/// This plugin will create a serializer.
///
/// This plugin waits for the schema plugin.
export const serializer: MilkdownPlugin = (ctx) => {
  ctx
    .inject(serializerCtx, outOfScope)
    .inject(documentSerializerCtx, outOfScope)
    .inject(serializerTimerCtx, [SchemaReady])
    .record(SerializerReady)

  return async () => {
    await ctx.waitTimers(serializerTimerCtx)
    const remark = ctx.get(remarkCtx)
    const schema = ctx.get(schemaCtx)

    const defaultSerializer = SerializerState.create(schema, remark)
    ctx.set(serializerCtx, defaultSerializer)
    ctx.set(
      documentSerializerCtx,
      createDocumentSerializer(
        ctx,
        defaultSerializer,
        SerializerState.createSegmenter(schema, remark)
      )
    )
    ctx.done(SerializerReady)

    return () => {
      ctx
        .remove(serializerCtx)
        .remove(documentSerializerCtx)
        .remove(serializerTimerCtx)
        .clearTimer(SerializerReady)
    }
  }
}

withMeta(serializer, {
  displayName: 'Serializer',
})
