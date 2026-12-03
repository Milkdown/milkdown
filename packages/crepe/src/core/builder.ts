import type { MilkdownPlugin } from '@milkdown/kit/ctx'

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
  /// replace the ones before it anyway. `forNext` is true when it was set
  /// while a recreation destroyed the editor that was there: then it is
  /// for the next editor, not for the one that is destroyed.
  #afterCreate: { apply: () => void; forNext: boolean } | null = null

  /// @internal
  /// Whether `create` of this builder is running. It is also true while
  /// a recreation destroys the editor that was there.
  #creating = false

  /// @internal
  /// Whether a creation is running, also one that was started on
  /// `editor` directly.
  readonly #isCreating = () =>
    this.#creating || this.#editor.status === EditorStatus.OnCreate

  /// @internal
  /// The listener manager of the current creation. It is set when the
  /// listener plugin is prepared and cleared when the editor is
  /// destroyed. `listenerCtx` cannot tell this: the slice stays in the
  /// ctx after a destruction, with the manager of the old editor.
  #listenerManager: ListenerManager | null = null

  /// @internal
  /// The listeners that were registered while a creation was running but
  /// before its listener plugin was prepared. They are added to its
  /// listener manager when it is prepared.
  #pendingListeners: Array<(api: ListenerManager) => void> = []

  /// @internal
  /// Prepared right after the listener plugin, so the listener manager of
  /// the creation is there, and no plugin has run yet.
  readonly #trackListener: MilkdownPlugin = (ctx) => {
    const manager = ctx.get(listenerCtx)
    this.#listenerManager = manager
    const pending = this.#pendingListeners
    this.#pendingListeners = []
    pending.forEach((fn) => fn(manager))
    return () => () => {
      if (this.#listenerManager === manager) this.#listenerManager = null
      // A markdown that was set during the creation of this editor is for
      // this editor. It would be applied over a later document.
      if (!this.#afterCreate?.forNext) this.#afterCreate = null
    }
  }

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
      .use(this.#trackListener)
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
    // Only the call that starts the creation ends it.
    const first = !this.#creating
    this.#creating = true
    let editor: Editor
    try {
      editor = await this.#editor.create()
    } catch (error) {
      this.#afterCreate = null
      this.#pendingListeners = []
      throw error
    } finally {
      if (first) this.#creating = false
    }
    // A second call during a creation comes back at once, before the
    // editor is there. The call that created the editor runs what waits.
    if (editor.status === EditorStatus.Created) {
      const waiting = this.#afterCreate
      this.#afterCreate = null
      waiting?.apply()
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
      default:
        // During a creation, the markdown is for that creation only. Its
        // config can be read already, and a recreation that destroys the
        // editor first would keep a config for every later creation.
        if (this.#isCreating()) {
          this.#afterCreate = {
            apply,
            forNext: this.#editor.status !== EditorStatus.OnCreate,
          }
          break
        }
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
    if (status === EditorStatus.Created) {
      this.#editor.action((ctx) => fn(ctx.get(listenerCtx)))
      return this
    }
    if (this.#isCreating()) {
      // The listener manager of the creation is set once the listener
      // plugin is prepared. Before that, in an `OnCreate` status callback
      // or while a recreation destroys the editor, the listener waits for
      // it. A config could be read already, and would count for every
      // later creation.
      const manager =
        status === EditorStatus.OnCreate ? this.#listenerManager : null
      if (manager) fn(manager)
      else this.#pendingListeners.push(fn)
      return this
    }
    // Before the creation, the listeners are a config for every creation.
    this.#editor.config((ctx) => {
      const listener = ctx.get(listenerCtx)
      fn(listener)
    })
    return this
  }
}
