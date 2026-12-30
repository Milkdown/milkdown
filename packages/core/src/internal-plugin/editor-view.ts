import type { Ctx, MilkdownPlugin, TimerType } from '@milkdown/ctx'
import type { DirectEditorProps } from '@milkdown/prose/view'

import { createSlice, createTimer } from '@milkdown/ctx'
import { Plugin, PluginKey } from '@milkdown/prose/state'
import { EditorView } from '@milkdown/prose/view'

import { withMeta } from '../__internal__'
import {
  editorStateCtx,
  editorViewCtx,
  markViewCtx,
  nodeViewCtx,
  prosePluginsCtx,
} from './atoms'
import { EditorStateReady } from './editor-state'
import { InitReady } from './init'
import { pasteRulesCtx, PasteRulesReady } from './paste-rule'

type EditorOptions = Omit<DirectEditorProps, 'state'>

type RootType = Node | undefined | null | string

/// The timer which will be resolved when the editor view plugin is ready.
export const EditorViewReady = createTimer('EditorViewReady')

/// A slice that holds the timers to wait for before the plugin
/// runs. It defaults to `[EditorStateReady]`.
export const editorViewTimerCtx = createSlice(
  [] as TimerType[],
  'editorViewTimer'
)

/// A slice which contains the editor view options which will be passed to the
/// editor view.
export const editorViewOptionsCtx = createSlice(
  {} as Partial<EditorOptions>,
  'editorViewOptions'
)

/// A slice which contains the value to get the root element.
/// Can be a selector string, a node or null.
/// If it's null, the editor will be created in the body.
/// It defaults to null.
export const rootCtx = createSlice(null as RootType, 'root')

/// A slice which contains the actually root element.
export const rootDOMCtx = createSlice(null as unknown as HTMLElement, 'rootDOM')

/// A slice which contains the root element attributes.
/// You can add attributes to the root element by this slice.
export const rootAttrsCtx = createSlice(
  {} as Record<string, string>,
  'rootAttrs'
)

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
    .inject(editorViewCtx, {} as EditorView)
    .inject(editorViewOptionsCtx, {})
    .inject(rootDOMCtx, null as unknown as HTMLElement)
    .inject(rootAttrsCtx, {})
    .inject(editorViewTimerCtx, [EditorStateReady, PasteRulesReady])
    .record(EditorViewReady)

  return async () => {
    await ctx.wait(InitReady)

    const root = ctx.get(rootCtx) || document.body
    const el = typeof root === 'string' ? document.querySelector(root) : root

    ctx.update(prosePluginsCtx, (xs) => [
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
    ctx.done(EditorViewReady)

    return () => {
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

/// @internal
/// The plugin that takes the place of the editor view plugin when the
/// editor is created without a view.
/// It injects the slices that configs and plugins write to before a view
/// exists, and resolves `EditorViewReady` without creating a view.
/// It injects neither `editorViewCtx` nor `rootDOMCtx`.
export const noEditorView: MilkdownPlugin = (ctx) => {
  // A create with a view that failed before the view plugin ran leaves
  // these slices behind. Without a view they must not be there.
  ctx.remove(editorViewCtx).remove(rootDOMCtx)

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
