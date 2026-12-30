import type { MilkdownPlugin } from '@milkdown/ctx'

import {
  createDocumentSerializer,
  SerializerState,
} from '@milkdown/transformer'

import { parsedSourcesCtx, withMeta } from '../__internal__'
import {
  documentSerializerCtx,
  parserCtx,
  remarkCtx,
  schemaCtx,
  serializerCtx,
} from '../service'
import { outOfScope } from '../service/out-of-scope'
import { SchemaReady, SerializerReady, serializerTimerCtx } from './timers'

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
      // The slices are read on every call, so a parser or a serializer
      // that a plugin replaced or wrapped is the one that runs.
      createDocumentSerializer({
        getSerializer: () => ctx.get(serializerCtx),
        getParser: () => ctx.get(parserCtx),
        getSources: () => ctx.get(parsedSourcesCtx),
        defaultSerializer,
        split: SerializerState.createSegmenter(schema, remark),
      })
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
