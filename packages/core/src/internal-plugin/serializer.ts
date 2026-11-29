import type { Ctx, MilkdownPlugin, TimerType } from '@milkdown/ctx'
import type { Node } from '@milkdown/prose/model'
import type { MarkdownSource, Serializer } from '@milkdown/transformer'

import { createSlice, createTimer } from '@milkdown/ctx'
import { ctxCallOutOfScope } from '@milkdown/exception'
import { SerializerState } from '@milkdown/transformer'

import type { ParsedSources } from '../__internal__'
import type { MarkdownSourceState } from './markdown-source'

import { parsedSourcesCtx, withMeta } from '../__internal__'
import { remarkCtx } from './atoms'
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
/// byte. For any other document it calls the serializer in `serializerCtx`.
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

/// What the document serializer gave for a document, and what it gave it
/// for.
interface Result {
  serializer: Serializer
  current: MarkdownSource | null
  previous: MarkdownSource | null
  revision: number
  output: string
}

function createDocumentSerializer(ctx: Ctx): DocumentSerializer {
  // What the serializer writes for the document of a source. A document
  // that serializes to the same text has the content of the source.
  // Comparing the documents would not work: plugins change a document
  // right after it loads, for example to give each heading an id.
  const normalized = new WeakMap<
    MarkdownSource,
    { serializer: Serializer; markdown: string }
  >()
  const normalize = (serializer: Serializer, source: MarkdownSource) => {
    const cached = normalized.get(source)
    if (cached?.serializer === serializer) return cached.markdown

    const markdown = serializer(source.doc)
    normalized.set(source, { serializer, markdown })
    return markdown
  }

  // The last result for a document. `getMarkdown` and the listener often
  // ask for the same document, and a document that was not edited is
  // asked for again and again. A document never changes, so with the same
  // serializer and the same sources the result is the same.
  const results = new WeakMap<Node, Result>()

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

    const { current, previous } = sources
    const { revision } = known
    const last = results.get(doc)
    if (
      last?.serializer === serializer &&
      last.current === current &&
      last.previous === previous &&
      last.revision === revision
    )
      return last.output

    const markdown = serializer(doc)
    const same = candidates.filter(
      (source) => normalize(serializer, source) === markdown
    )
    const output = same.length ? closest(doc, same, known).source : markdown
    results.set(doc, { serializer, current, previous, revision, output })
    return output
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

    ctx.set(serializerCtx, SerializerState.create(schema, remark))
    ctx.set(documentSerializerCtx, createDocumentSerializer(ctx))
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
