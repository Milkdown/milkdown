import { imageBlockConfig } from '@milkdown/kit/component/image-block'
import {
  type DefaultValue,
  defaultValueCtx,
  Editor,
  EditorStatus,
  editorViewCtx,
  editorViewOptionsCtx,
  preserveSourceCtx,
  rootCtx,
} from '@milkdown/kit/core'
import { clipboard } from '@milkdown/kit/plugin/clipboard'
import { history } from '@milkdown/kit/plugin/history'
import { indent, indentConfig } from '@milkdown/kit/plugin/indent'
import {
  listener,
  listenerCtx,
  type ListenerManager,
} from '@milkdown/kit/plugin/listener'
import { trailing } from '@milkdown/kit/plugin/trailing'
import { upload, uploadConfig } from '@milkdown/kit/plugin/upload'
import { commonmark } from '@milkdown/kit/preset/commonmark'
import { gfm } from '@milkdown/kit/preset/gfm'
import {
  getMarkdown,
  setMarkdown,
  type SetMarkdownOptions,
} from '@milkdown/kit/utils'

import type { CrepeFeatureConfig } from '../feature'
import type { DefineFeature } from '../feature/shared'

import { CrepeFeature } from '../feature'
import { CrepeCtx, FeaturesCtx, useCrepeFeatures } from './slice'

/// The crepe builder configuration.
export interface CrepeBuilderConfig {
  /// The root element for the editor.
  /// Supports both DOM nodes and CSS selectors,
  /// If not provided, the editor will be appended to the body.
  root?: Node | string | null

  /// The default value for the editor.
  defaultValue?: DefaultValue

  /// Keep the markdown that the editor was loaded from.
  /// With this option on, `getMarkdown` and the `markdownUpdated` listener
  /// give that markdown back for as long as the content is the same.
  /// After an edit, the blocks that changed are written again, and every
  /// other block keeps the text it had where that is possible.
  /// It is off by default: the serializer then writes the whole document
  /// in its normalized form.
  preserveSource?: boolean
}

/// The crepe builder class.
/// This class allows users to manually add features to the editor.
export class CrepeBuilder {
  /// @internal
  readonly #editor: Editor

  /// @internal
  readonly #rootElement: Node

  /// @internal
  #editable = true

  /// @internal
  /// The markdown that was set while the editor was being created. It
  /// waits for the created editor. Only the last one is kept: it would
  /// replace the ones before it anyway.
  #afterCreate: (() => void) | null = null

  /// @internal
  /// The listeners that were registered while `create` was running but
  /// before the listener plugin was prepared. The creation adds them to
  /// its listener manager.
  #pendingListeners: Array<(api: ListenerManager) => void> = []

  /// The constructor of the crepe builder.
  /// You can pass configs to the builder to configure the editor.
  constructor({
    root,
    defaultValue = '',
    preserveSource = false,
  }: CrepeBuilderConfig = {}) {
    this.#rootElement =
      (typeof root === 'string' ? document.querySelector(root) : root) ??
      document.body
    this.#editor = Editor.make()
      .config((ctx) => {
        ctx.inject(CrepeCtx, this)
        ctx.inject(FeaturesCtx, [])
      })
      .config((ctx) => {
        const pending = this.#pendingListeners
        this.#pendingListeners = []
        if (pending.length === 0) return
        const listener = ctx.get(listenerCtx)
        pending.forEach((fn) => fn(listener))
      })
      .config((ctx) => {
        ctx.set(rootCtx, this.#rootElement)
        ctx.set(defaultValueCtx, defaultValue)
        ctx.set(preserveSourceCtx, preserveSource)
        ctx.set(editorViewOptionsCtx, {
          editable: () => this.#editable,
        })
        ctx.update(indentConfig.key, (value) => ({
          ...value,
          size: 4,
        }))
        ctx.update(uploadConfig.key, (prev) => ({
          ...prev,
          uploader: async (files, schema, ctx) => {
            const features = useCrepeFeatures(ctx).get()
            const hasImageBlock = features.includes(CrepeFeature.ImageBlock)
            const nodeType = hasImageBlock
              ? schema.nodes['image-block']
              : schema.nodes['image']

            if (!nodeType) return []

            const onUpload = hasImageBlock
              ? ctx.get(imageBlockConfig.key).onUpload
              : undefined

            const images: File[] = []
            for (let i = 0; i < files.length; i++) {
              const file = files.item(i)
              if (file && file.type.includes('image')) images.push(file)
            }

            const nodes = await Promise.all(
              images.map(async (file) => {
                const src = onUpload
                  ? await onUpload(file)
                  : URL.createObjectURL(file)
                return nodeType.createAndFill({ src })!
              })
            )

            return nodes
          },
        }))
      })
      .use(commonmark)
      .use(listener)
      .use(history)
      .use(indent)
      .use(trailing)
      .use(clipboard)
      .use(upload)
      .use(gfm)
  }

  /// Add a feature to the editor.
  addFeature: {
    <T extends CrepeFeature>(
      feature: DefineFeature<CrepeFeatureConfig[T]>,
      config?: CrepeFeatureConfig[T]
    ): CrepeBuilder
    <C>(feature: DefineFeature<C>, config?: C): CrepeBuilder
  } = (feature: DefineFeature, config?: never) => {
    feature(this.#editor, config)
    return this
  }

  /// Create the editor.
  create = async () => {
    let editor: Editor
    try {
      editor = await this.#editor.create()
    } catch (error) {
      this.#afterCreate = null
      this.#pendingListeners = []
      throw error
    }
    // A second call during a creation comes back at once, before the
    // editor is there. The call that created the editor runs what waits.
    if (editor.status === EditorStatus.Created) {
      const waiting = this.#afterCreate
      this.#afterCreate = null
      waiting?.()
    }
    return editor
  }

  /// Destroy the editor.
  destroy = () => {
    return this.#editor.destroy()
  }

  /// Get the milkdown editor instance.
  get editor(): Editor {
    return this.#editor
  }

  /// Get the readonly state of the editor.
  get readonly() {
    return !this.#editable
  }

  /// Set the readonly mode of the editor.
  setReadonly = (value: boolean) => {
    this.#editable = !value
    this.#editor.action((ctx) => {
      if (this.#editor.status === EditorStatus.Created) {
        const view = ctx.get(editorViewCtx)
        view.setProps({
          editable: () => !value,
        })
      }
    })
    return this
  }

  /// Get the markdown content of the editor.
  getMarkdown = () => {
    return this.#editor.action(getMarkdown())
  }

  /// Set the markdown content of the editor.
  ///
  /// Before the editor is created, the markdown becomes its initial
  /// content, in place of `defaultValue`. After that, it runs the
  /// `setMarkdown` macro from `@milkdown/kit/utils`: only the parts that
  /// differ change, the selection is kept, and the change can be undone.
  /// See `SetMarkdownOptions` for the options. During an IME composition
  /// the change waits for the composition to end.
  ///
  /// While `create` is running, the markdown waits for the editor and is
  /// then set in the same way as after the creation. Of several calls in
  /// that time only the last one is applied.
  setMarkdown = (markdown: string, options?: SetMarkdownOptions) => {
    const apply = () => {
      this.#editor.action(setMarkdown(markdown, options))
    }
    switch (this.#editor.status) {
      case EditorStatus.Created:
        // A markdown that waits for the creation is older than this one.
        // This happens in a `Created` status callback, which runs before
        // `create` resumes.
        this.#afterCreate = null
        apply()
        break
      // The creation has read its config already. A config that is added
      // now would only count for the next creation.
      case EditorStatus.OnCreate:
        this.#afterCreate = apply
        break
      default:
        this.#editor.config((ctx) => {
          ctx.set(defaultValueCtx, markdown)
        })
    }
    return this
  }

  /// Register event listeners.
  ///
  /// Before the editor is created, the listeners are kept for every
  /// creation. After that, and while `create` is running, they are added
  /// to the editor that is there, and a `beforeMount` or `mounted`
  /// listener can be too late for it.
  on = (fn: (api: ListenerManager) => void) => {
    const { status } = this.#editor
    // Before the creation, the listeners are a config for every creation.
    if (status !== EditorStatus.Created && status !== EditorStatus.OnCreate) {
      this.#editor.config((ctx) => {
        const listener = ctx.get(listenerCtx)
        fn(listener)
      })
      return this
    }
    this.#editor.action((ctx) => {
      // An `OnCreate` status callback runs before the plugins are
      // prepared, so the listener manager is not there yet. The listener
      // waits for it in this creation. A config that is added now could
      // also count for every later creation.
      if (!ctx.isInjected(listenerCtx)) {
        this.#pendingListeners.push(fn)
        return
      }
      fn(ctx.get(listenerCtx))
    })
    return this
  }
}
