import type { Ctx, MilkdownPlugin } from '@milkdown/ctx'
import type {
  MarkViewConstructor,
  NodeViewConstructor,
} from '@milkdown/prose/view'

import {
  SchemaReady,
  editorViewTimerCtx,
  markViewCtx,
  nodeViewCtx,
} from '@milkdown/core'
import { NodeType } from '@milkdown/prose/model'

import type { $Mark, $Node } from '.'

import { PluginKind, setKind } from './kind'
import { addTimer } from './utils'

/// @internal
/// The kind of the view of a node or of a mark. The type of the schema is
/// not there before the editor runs, so the kind comes from the metadata of
/// the plugin of the node or the mark.
const viewKind = (type: $Node | $Mark) =>
  type.meta?.kind === PluginKind.MarkSchema
    ? PluginKind.MarkView
    : PluginKind.NodeView

/// @internal
export type $View<T extends $Node | $Mark> = MilkdownPlugin & {
  type: T
}

/// @internal
export type GetConstructor<T extends $Node | $Mark> = T extends $Node
  ? NodeViewConstructor
  : T extends $Mark
    ? MarkViewConstructor
    : NodeViewConstructor | MarkViewConstructor

/// Create a
/// [prosemirror node/mark view](https://prosemirror.net/docs/ref/#view.NodeView)
/// plugin. It takes two arguments
/// - `type`: The node/mark plugin that needs to add a view.
/// - `view`: The factory that creates the view. It should return a function
///   that returns a
///   [node/mark view constructor](https://prosemirror.net/docs/ref/#view.NodeView).
///
/// Additional property:
/// - `type`: The node/mark plugin that needs to add a view.
export function $view<
  T extends $Node | $Mark,
  V extends NodeViewConstructor | MarkViewConstructor = GetConstructor<T>,
>(type: T, view: (ctx: Ctx) => V): $View<T> {
  const plugin: MilkdownPlugin = (ctx) => async () => {
    await ctx.wait(SchemaReady)
    const v = view(ctx)
    if (type.type(ctx) instanceof NodeType)
      ctx.update(nodeViewCtx, (ps) => [
        ...ps,
        [type.id, v] as [string, NodeViewConstructor],
      ])
    else
      ctx.update(markViewCtx, (ps) => [
        ...ps,
        [type.id, v] as [string, MarkViewConstructor],
      ])

    return () => {
      if (type.type(ctx) instanceof NodeType)
        ctx.update(nodeViewCtx, (ps) => ps.filter((x) => x[0] !== type.id))
      else ctx.update(markViewCtx, (ps) => ps.filter((x) => x[0] !== type.id))
    }
  }

  // The type is known before the plugin runs.
  ;(<$View<T>>plugin).type = type

  return setKind(<$View<T>>plugin, viewKind(type), type.id)
}

/// The async version for `$view`. You can use `await` in the factory when
/// creating the view.
///
/// Additional property:
/// - `type`: The node/mark plugin that needs to add a view.
/// - `timer`: The timer which will be resolved when the view is ready.
export function $viewAsync<
  T extends $Node | $Mark,
  V extends NodeViewConstructor | MarkViewConstructor = GetConstructor<T>,
>(type: T, view: (ctx: Ctx) => Promise<V>, timerName?: string) {
  const plugin = addTimer<$View<T>>(
    async (ctx) => {
      await ctx.wait(SchemaReady)
      const v = await view(ctx)
      if (type.type(ctx) instanceof NodeType)
        ctx.update(nodeViewCtx, (ps) => [
          ...ps,
          [type.id, v] as [string, NodeViewConstructor],
        ])
      else
        ctx.update(markViewCtx, (ps) => [
          ...ps,
          [type.id, v] as [string, MarkViewConstructor],
        ])

      return () => {
        if (type.type(ctx) instanceof NodeType)
          ctx.update(nodeViewCtx, (ps) => ps.filter((x) => x[0] !== type.id))
        else ctx.update(markViewCtx, (ps) => ps.filter((x) => x[0] !== type.id))
      }
    },
    editorViewTimerCtx,
    timerName
  )
  // The type is known before the plugin runs.
  plugin.type = type
  return setKind(plugin, viewKind(type), type.id)
}
