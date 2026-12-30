import type { MilkdownPlugin } from '@milkdown/ctx'
import type {
  MarkSchema,
  NodeSchema,
  RemarkParser,
} from '@milkdown/transformer'

import { Schema } from '@milkdown/prose/model'

import { withMeta } from '../__internal__'
import { marksCtx, nodesCtx, remarkPluginsCtx } from '../registry'
import { remarkCtx, schemaCtx } from '../service'
import { InitReady, SchemaReady, schemaTimerCtx } from './timers'

function extendPriority<T extends NodeSchema | MarkSchema>(x: T): T {
  return {
    ...x,
    parseDOM: x.parseDOM?.map((rule) => ({ priority: x.priority, ...rule })),
  }
}

/// The schema plugin.
/// This plugin will load all nodes spec and marks spec and create a schema.
///
/// This plugin waits for the init plugin.
export const schema: MilkdownPlugin = (ctx) => {
  ctx
    .inject(schemaCtx, {} as Schema)
    .inject(nodesCtx, [])
    .inject(marksCtx, [])
    .inject(schemaTimerCtx, [InitReady])
    .record(SchemaReady)

  return async () => {
    await ctx.waitTimers(schemaTimerCtx)

    const remark = ctx.get(remarkCtx)
    const remarkPlugins = ctx.get(remarkPluginsCtx)

    const processor = remarkPlugins.reduce(
      (acc: RemarkParser, plug) =>
        acc.use(plug.plugin, plug.options) as unknown as RemarkParser,
      remark
    )
    ctx.set(remarkCtx, processor)

    const nodes = Object.fromEntries(
      ctx.get(nodesCtx).map(([key, x]) => [key, extendPriority(x)])
    )
    const marks = Object.fromEntries(
      ctx.get(marksCtx).map(([key, x]) => [key, extendPriority(x)])
    )
    const schema = new Schema({ nodes, marks })

    ctx.set(schemaCtx, schema)

    ctx.done(SchemaReady)

    return () => {
      ctx
        .remove(schemaCtx)
        .remove(nodesCtx)
        .remove(marksCtx)
        .remove(schemaTimerCtx)
        .clearTimer(SchemaReady)
    }
  }
}

withMeta(schema, {
  displayName: 'Schema',
})
