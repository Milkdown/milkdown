import type { Ctx, MilkdownPlugin } from '@milkdown/ctx'

import { Plugin, PluginKey } from '@milkdown/prose/state'
import { EditorView } from '@milkdown/prose/view'

import { batch, closeRegistry, withMeta } from '../__internal__'
import { editorViewOptionsCtx, rootAttrsCtx, rootCtx } from '../config'
import {
  leadingProsePluginsCtx,
  markViewCtx,
  nodeViewCtx,
  pasteRulesCtx,
} from '../registry'
import { editorStateCtx, editorViewCtx, rootDOMCtx } from '../service'
import {
  EditorStateReady,
  EditorViewReady,
  editorViewTimerCtx,
  InitReady,
  PasteRulesReady,
} from './timers'

function createViewContainer(root: Node, ctx: Ctx) {
  const container = document.createElement('div')
  container.className = 'milkdown'
  root.appendChild(container)
  ctx.set(rootDOMCtx, container)

  const attrs = ctx.get(rootAttrsCtx)
  Object.entries(attrs).forEach(([key, value]) =>
    container.setAttribute(key, value)
  )

  return container
}

/// The node views or the mark views for the view, after a change of
/// their registry. `current` is what the view has, `owned` is what the
/// registry gave it the last time, and `registry` is what the registry
/// has now. An entry that the host put in the view is not `owned`, and
/// it stays.
function refreshViews<T>(
  current: Record<string, T> | undefined,
  owned: Record<string, T>,
  registry: Record<string, T>
): Record<string, T> {
  // No prototype: a node can have a name like `toString`, and that is
  // not a view of the host.
  const next: Record<string, T> = Object.assign(Object.create(null), current)
  Object.entries(owned).forEach(([name, view]) => {
    if (next[name] === view) delete next[name]
  })
  Object.entries(registry).forEach(([name, view]) => {
    if (!(name in next)) next[name] = view
  })
  return next
}

function prepareViewDom(dom: Element) {
  dom.classList.add('editor')
  dom.setAttribute('role', 'textbox')
}

/// A plugin for the view itself that says when the plugin views are all
/// destroyed. It must be the first plugin of the view: ProseMirror
/// destroys the plugin views from the last one to the first.
function watchPluginViews() {
  let destroyed = false
  const plugin = new Plugin({
    // The plugin views are made again when the plugins change.
    view: () => {
      destroyed = false
      return {
        destroy: () => {
          destroyed = true
        },
      }
    },
  })
  const areDestroyed = (view: EditorView) => {
    if (view.props.plugins?.[0] === plugin) return destroyed
    // `setProps` took the plugin off the view or put a plugin before it,
    // so it says nothing. The view takes its element out of the page
    // after the plugin views.
    return !view.dom.parentNode
  }
  return { plugin, areDestroyed }
}

/// Destroy the view to its end, also when a plugin view throws in its
/// `destroy`. The first error is thrown after that.
///
/// ProseMirror takes a plugin view off its list before it destroys it,
/// so another call goes on with the plugin views that are left, and then
/// takes the editor out of the page. The view that puts the container of
/// the editor back is one of them.
///
/// A node view that throws is not tried again. It is still in the view,
/// so it fails again, and the node views before it are destroyed twice.
function destroyView(
  view: EditorView,
  pluginViewsAreDestroyed: (view: EditorView) => boolean
) {
  let failed: { reason: unknown } | undefined
  // Each call that fails takes one plugin view off or more, so there are
  // no more calls than plugins, and one to end.
  const plugins = (view.props.plugins?.length ?? 0) + view.state.plugins.length
  for (let left = plugins; left >= 0; left -= 1) {
    try {
      view.destroy()
      break
    } catch (reason) {
      failed ??= { reason }
      if (pluginViewsAreDestroyed(view)) break
    }
  }
  if (failed) throw failed.reason
}

const key = new PluginKey('MILKDOWN_VIEW_CLEAR')

/// The editor view plugin.
/// This plugin will create an editor view.
///
/// This plugin waits for the editor state plugin.
export const editorView: MilkdownPlugin = (ctx) => {
  ctx
    .inject(rootCtx, null)
    .inject(editorViewCtx)
    .inject(editorViewOptionsCtx, {})
    .inject(rootDOMCtx, null as unknown as HTMLElement)
    .inject(rootAttrsCtx, {})
    .inject(editorViewTimerCtx, [EditorStateReady, PasteRulesReady])
    .record(EditorViewReady)

  return async () => {
    await ctx.wait(InitReady)

    const root = ctx.get(rootCtx) || document.body
    const el = typeof root === 'string' ? document.querySelector(root) : root

    ctx.update(leadingProsePluginsCtx, (xs) => [
      new Plugin({
        key,
        view: (editorView) => {
          const container = el ? createViewContainer(el, ctx) : undefined

          const handleDOM = () => {
            if (container && el) {
              const editor = editorView.dom
              el.replaceChild(container, editor)
              container.appendChild(editor)
            }
          }
          handleDOM()
          return {
            destroy: () => {
              if (container?.parentNode)
                container?.parentNode.replaceChild(editorView.dom, container)

              container?.remove()
            },
          }
        },
      }),
      ...xs,
    ])

    await ctx.waitTimers(editorViewTimerCtx)

    const state = ctx.get(editorStateCtx)
    const options = ctx.get(editorViewOptionsCtx)
    const nodeViews = Object.fromEntries(ctx.get(nodeViewCtx))
    const markViews = Object.fromEntries(ctx.get(markViewCtx))
    const pluginViews = watchPluginViews()
    const view = new EditorView(el as Node, {
      state,
      nodeViews,
      markViews,
      transformPasted: (slice, view, isPlainText) => {
        ctx
          .get(pasteRulesCtx)
          .sort((a, b) => (b.priority ?? 50) - (a.priority ?? 50))
          .map((rule) => rule.run)
          .forEach((runner) => {
            slice = runner(slice, view, isPlainText)
          })

        return slice
      },
      ...options,
      plugins: [pluginViews.plugin, ...(options.plugins ?? [])],
    })
    prepareViewDom(view.dom)
    ctx.set(editorViewCtx, view)

    // The registries of the view are read by now. A node view or a mark
    // view that comes later goes into the view in the next microtask, one
    // time for all the changes of that time. The view options of the
    // user still win: a registry is not used when the options have that
    // kind of view. So does a view that the host gave to the view later
    // with `setProps`.
    let fromRegistry = { nodeViews, markViews }
    const apply = batch(
      () => {
        const next = {
          nodeViews: Object.fromEntries(ctx.get(nodeViewCtx)),
          markViews: Object.fromEntries(ctx.get(markViewCtx)),
        }
        const owned = fromRegistry
        // Before `setProps`: the view has the new props also when a
        // view throws while it is drawn.
        fromRegistry = next
        view.setProps({
          // Always a new object. ProseMirror makes its views again only
          // when this object is not the one it had, also for a mark view.
          nodeViews: options.nodeViews
            ? { ...view.props.nodeViews }
            : refreshViews(
                view.props.nodeViews,
                owned.nodeViews,
                next.nodeViews
              ),
          ...(options.markViews
            ? {}
            : {
                markViews: refreshViews(
                  view.props.markViews,
                  owned.markViews,
                  next.markViews
                ),
              }),
        })
      },
      () => view.isDestroyed
    )
    const open = [
      closeRegistry(ctx, nodeViewCtx, apply),
      closeRegistry(ctx, markViewCtx, apply),
    ]

    ctx.done(EditorViewReady)

    return () => {
      open.forEach((fn) => fn())
      try {
        destroyView(view, pluginViews.areDestroyed)
      } finally {
        // A transaction can come after the view is destroyed, for example
        // from a debounced callback or an animation frame. ProseMirror
        // still applies it, and the plugins of the state then read slices
        // that are gone. The view has no document to show, so the
        // transaction is dropped.
        view.dispatch = () => undefined
        // Also when the view fails to destroy, which it does when a node
        // view throws in its `destroy`. The slices must not outlive it.
        ctx
          .remove(rootCtx)
          .remove(editorViewCtx)
          .remove(editorViewOptionsCtx)
          .remove(rootDOMCtx)
          .remove(rootAttrsCtx)
          .remove(editorViewTimerCtx)
          .clearTimer(EditorViewReady)
      }
    }
  }
}

withMeta(editorView, {
  displayName: 'EditorView',
})

/// The plugin that takes the place of the editor view plugin when the
/// editor is created without a view.
/// It injects the slices that configs and plugins write to before a view
/// exists, and resolves `EditorViewReady` without creating a view.
/// It injects neither `editorViewCtx` nor `rootDOMCtx`.
export const noEditorView: MilkdownPlugin = (ctx) => {
  ctx
    .inject(rootCtx, null)
    .inject(editorViewOptionsCtx, {})
    .inject(rootAttrsCtx, {})
    .inject(editorViewTimerCtx, [EditorStateReady, PasteRulesReady])
    .record(EditorViewReady)

  return async () => {
    await ctx.wait(InitReady)
    await ctx.waitTimers(editorViewTimerCtx)
    ctx.done(EditorViewReady)

    return () => {
      ctx
        .remove(rootCtx)
        .remove(editorViewOptionsCtx)
        .remove(rootAttrsCtx)
        .remove(editorViewTimerCtx)
        .clearTimer(EditorViewReady)
    }
  }
}

withMeta(noEditorView, {
  displayName: 'NoEditorView',
})
