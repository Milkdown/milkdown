import type { MilkdownPlugin } from '@milkdown/kit/ctx'
import type { EditorProps, EditorView } from '@milkdown/kit/prose/view'

import { imageBlockConfig } from '@milkdown/kit/component/image-block'
import {
  type DefaultValue,
  defaultValueCtx,
  Editor,
  EditorStatus,
  editorViewCtx,
  EditorViewReady,
  editorViewOptionsCtx,
  preserveSourceCtx,
  rootAttrsCtx,
  rootCtx,
  rootDOMCtx,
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
import { uploadConfig } from '@milkdown/kit/plugin/upload'
import {
  commonmark,
  listItemKeymap,
  remarkUnsupportedPlugin,
} from '@milkdown/kit/preset/commonmark'
import { gfm } from '@milkdown/kit/preset/gfm'
import {
  getMarkdown,
  setMarkdown,
  type SetMarkdownOptions,
} from '@milkdown/kit/utils'

import type { CrepeFeatureConfig } from '../feature'
import type { DefineFeature } from '../feature/shared'

import { CrepeFeature } from '../feature'
import { withMeta } from '../utils'
import { focusSelection } from './focus-selection'
import { footnoteView } from './footnote'
import { type CrepeFormat, resolveExclude, withoutFormats } from './format'
import { type CrepeLocale, LocaleCtx, resolveLocale } from './locale'
import { CrepeCtx, FeaturesCtx, TabIndentCtx, useCrepeFeatures } from './slice'
import { type CrepeThemeName, themeAttribute, ThemeCtx } from './theme'

type NodeViews = NonNullable<EditorProps['nodeViews']>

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

  /// The accessible name of the editable area, set as its `aria-label`.
  /// The area has the `textbox` role, which a screen reader announces
  /// with its name. Prefer `ariaLabelledBy` when the page shows a label.
  ariaLabel?: string

  /// The id of the element that labels the editable area, set as its
  /// `aria-labelledby`. Use it when the editor replaces a form field that
  /// has a visible `<label>`: give the label an id and pass that id here.
  ariaLabelledBy?: string

  /// Whether Tab and Shift-Tab indent. On by default: Tab inserts spaces,
  /// and in a list it nests the item. Turn it off when the editor sits in
  /// a form, so that Tab moves the focus out of the editor, as it does
  /// in a `<textarea>`. List items still nest with `Mod-]` and lift with
  /// `Mod-[`. Tab still moves between the cells of a table, and leaves
  /// the table after the last cell. In a code block, Tab leaves the
  /// block instead of indenting.
  tabIndent?: boolean

  /// The texts of the UI, by key, for localization. A key that is not
  /// given keeps its English text, so a locale can be partial. See
  /// `defaultLocale` for the keys. An option of a feature that sets one
  /// of these texts, such as `boldLabel`, wins over the locale. Use
  /// `setLocale` to change the texts later.
  locale?: Partial<CrepeLocale>

  /// The formats to make the editor without, for an editor that allows
  /// only some of markdown, such as a comment field with no headings and
  /// no tables. An excluded format has no node or mark in the schema, so
  /// it cannot be typed, pasted or set. Its input rules, commands and
  /// keys go with it, and so do its items in the toolbar, the top bar and
  /// the slash menu. A feature that works on an excluded format is not
  /// added: the table feature without `Table`, the link tooltip without
  /// `Link`, the image block without `Image`, and CodeMirror and LaTeX
  /// without `CodeBlock`.
  ///
  /// Markdown can still have the syntax of an excluded format, also in
  /// text that is pasted. It is kept as text: without `Image`,
  /// `![alt](url)` is that text. HTML that is pasted is read by the
  /// schema, which drops an element it has no node for and keeps the
  /// text in it.
  ///
  /// ```typescript
  /// new Crepe({ exclude: ['Heading', 'Table', 'Image'] })
  /// ```
  exclude?: CrepeFormat[]

  /// The theme of the editor. It is set as the `data-crepe-theme`
  /// attribute of the `.milkdown` container, and the theme file with
  /// that name gives the colors and the fonts. Crepe does not load the
  /// file: import each theme that the editor can use. Without a theme,
  /// the theme file that was loaded last applies.
  ///
  /// A name of a theme that is not loaded leaves the editor without the
  /// variables of a theme. Use `setTheme` to change the theme later.
  ///
  /// ```typescript
  /// import '@milkdown/crepe/theme/nord.css'
  /// import '@milkdown/crepe/theme/nord-dark.css'
  ///
  /// const crepe = new Crepe({ theme: 'nord' })
  /// ```
  theme?: CrepeThemeName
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
  /// The formats that the editor is made without.
  readonly #exclude: ReadonlySet<CrepeFormat>

  /// @internal
  /// The plugin that keeps the markdown of an excluded format as text. It
  /// has to come after every other remark plugin, and a feature can add
  /// one. So it is used again after each feature, and only the one that
  /// was used last runs.
  #unsupported: MilkdownPlugin | null = null

  /// @internal
  readonly #useUnsupportedLast = () => {
    if (this.#exclude.size === 0) return
    const plugin: MilkdownPlugin = (ctx) =>
      this.#unsupported === plugin
        ? remarkUnsupportedPlugin.plugin(ctx)
        : () => {}
    withMeta(plugin, {
      displayName: 'Remark<remarkUnsupportedPlugin>',
      group: 'Crepe',
    })
    this.#unsupported = plugin
    this.#editor.use(plugin)
  }

  /// @internal
  /// The texts of the UI. Each creation starts with them.
  #locale: CrepeLocale

  /// @internal
  /// The name of the theme. Each creation starts with it.
  #theme: CrepeThemeName | undefined

  /// @internal
  /// Whether the creation that is running has injected its slices of
  /// the builder: the locale and the theme.
  #slicesInjected = false

  /// @internal
  /// The node view that each constructor of `setLocale` calls. A view
  /// can get a constructor from elsewhere at any time, so what is wrapped
  /// is read from the view at each redraw, and this map tells a wrapper
  /// of ours from a constructor of the host.
  #wrappedNodeViews = new WeakMap<NodeViews[string], NodeViews[string]>()

  /// @internal
  /// The markdown that was set while a creation was running, before its
  /// editor view was there. It is set once the view is there. Only the
  /// last one is kept: it would replace the ones before it anyway.
  ///
  /// `running` tells which creation it is for: the one that was running
  /// when it was given, or the next one that starts. A creation takes
  /// what is for the next one when it starts, and drops what was for a
  /// creation before it.
  #afterCreate: { apply: () => void; running: boolean } | null = null

  /// @internal
  /// Whether the editor view of the current creation is there. It is
  /// cleared when the editor is destroyed.
  #viewReady = false

  /// @internal
  /// The calls of `create` of this builder that are running. A call also
  /// runs while it waits for the editor that was there to be destroyed.
  /// A destroy in that time takes the calls back, and they are not here
  /// after it.
  readonly #calls = new Set<object>()

  /// @internal
  /// Whether a creation is running, also one that was started on
  /// `editor` directly, or a call of `create` waits to start one.
  readonly #isCreating = () =>
    this.#calls.size > 0 || this.#editor.status === EditorStatus.OnCreate

  /// @internal
  /// Whether the creation that is running has been tracked. It has not
  /// in its `OnCreate` status callback, which comes before any plugin.
  #tracked = false

  /// @internal
  /// Whether a creation is running and has been tracked. A creation
  /// that ends says so: its cleanup runs, its wait for the view fails,
  /// or its plugins are not loaded. The status is read as well, since
  /// an editor that is created is tracked until it is destroyed, and
  /// a destroy can fail before the cleanup runs.
  readonly #isTracked = () => {
    if (this.#editor.status !== EditorStatus.OnCreate) this.#tracked = false
    return this.#tracked
  }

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
  /// Tracks each creation, whether it was started with `create` or on
  /// `editor` directly. It is prepared right after the listener plugin,
  /// so the listener manager of the creation is there, and no plugin has
  /// run yet.
  readonly #trackCreation: MilkdownPlugin = (ctx) => {
    const manager = ctx.get(listenerCtx)
    this.#listenerManager = manager
    // What is for a creation before this one was never set: that
    // creation failed before its view was there. The rest is for this
    // creation now.
    const given = this.#afterCreate
    this.#afterCreate =
      given && !given.running ? { ...given, running: true } : null
    this.#tracked = true
    // A plugin after this one can fail when it is prepared. Then no
    // plugin is loaded, and nothing tells that the creation ended. The
    // plugins are loaded right after they are prepared, so it is known
    // after this turn.
    let loads = false
    void Promise.resolve().then(() => {
      if (loads) return
      this.#tracked = false
      if (this.#afterCreate?.running) this.#afterCreate = null
    })
    // Last, with the creation tracked: a listener that registers another
    // one gets the manager of this creation for it.
    const pending = this.#pendingListeners
    this.#pendingListeners = []
    pending.forEach((fn) => fn(manager))
    return async () => {
      loads = true
      try {
        await ctx.wait(EditorViewReady)
      } catch (error) {
        this.#tracked = false
        throw error
      }
      this.#viewReady = true
      const waiting = this.#afterCreate
      this.#afterCreate = null
      try {
        waiting?.apply()
      } catch (error) {
        // The editor is there. A markdown that cannot be set must not
        // fail its creation.
        console.error('[Crepe]: The markdown could not be set.', error)
      }
      return () => {
        this.#viewReady = false
        this.#slicesInjected = false
        this.#tracked = false
        if (this.#listenerManager === manager) this.#listenerManager = null
      }
    }
  }

  /// The constructor of the crepe builder.
  /// You can pass configs to the builder to configure the editor.
  constructor({
    root,
    defaultValue = '',
    preserveSource = false,
    ariaLabel,
    ariaLabelledBy,
    tabIndent = true,
    locale,
    exclude,
    theme,
  }: CrepeBuilderConfig = {}) {
    this.#exclude = resolveExclude(exclude)
    this.#rootElement =
      (typeof root === 'string' ? document.querySelector(root) : root) ??
      document.body
    this.#locale = resolveLocale(locale)
    this.#theme = theme
    withMeta(this.#trackCreation, {
      displayName: 'TrackCreation',
      group: 'Crepe',
    })
    this.#editor = Editor.make()
      .config((ctx) => {
        ctx.inject(CrepeCtx, this)
        ctx.inject(FeaturesCtx, [])
        ctx.inject(TabIndentCtx, tabIndent)
        ctx.inject(LocaleCtx, this.#locale)
        ctx.inject(ThemeCtx, this.#theme)
        this.#slicesInjected = true
      })
      .config((ctx) => {
        ctx.set(rootCtx, this.#rootElement)
        ctx.set(defaultValueCtx, defaultValue)
        ctx.set(preserveSourceCtx, preserveSource)
        // On the container, so that the first paint has the theme. The
        // slice can have attributes of the host. Without a theme, an
        // attribute of the theme that a plugin of the host set stays.
        const theme = this.#theme
        if (theme !== undefined)
          ctx.update(rootAttrsCtx, (attrs) => withThemeAttribute(attrs, theme))
        const attributes: Record<string, string> = {}
        if (ariaLabel) attributes['aria-label'] = ariaLabel
        if (ariaLabelledBy) attributes['aria-labelledby'] = ariaLabelledBy
        ctx.set(editorViewOptionsCtx, {
          editable: () => this.#editable,
          ...(Object.keys(attributes).length > 0 && { attributes }),
        })
        ctx.update(indentConfig.key, (value) => ({
          ...value,
          size: 4,
        }))
        if (!tabIndent) {
          // Keep the other keys of the list items, a host may have
          // rebound them.
          const withoutTab = (shortcuts: string | string[]) =>
            [shortcuts]
              .flat()
              .filter((key) => key !== 'Tab' && key !== 'Shift-Tab')
          ctx.update(listItemKeymap.key, (value) => ({
            ...value,
            SinkListItem: {
              ...value.SinkListItem,
              shortcuts: withoutTab(value.SinkListItem.shortcuts),
            },
            LiftListItem: {
              ...value.LiftListItem,
              shortcuts: withoutTab(value.LiftListItem.shortcuts),
            },
          }))
        }
        // Only the ImageBlock feature uses the upload plugin, which takes
        // over a pasted or dropped file. Without the feature, a file is
        // left to the editor. The config is always there, so that a host
        // can update it in both cases. Without the feature, an uploader of
        // the host runs only when the host also uses `uploadPlugin` from
        // `@milkdown/kit/plugin/upload`.
        ctx.update(uploadConfig.key, (prev) => ({
          ...prev,
          uploader: async (files, schema, ctx) => {
            const features = useCrepeFeatures(ctx).get()
            const nodeType = schema.nodes['image-block']
            if (!features.includes(CrepeFeature.ImageBlock) || !nodeType)
              return []

            const { onUpload } = ctx.get(imageBlockConfig.key)
            const images: File[] = []
            for (let i = 0; i < files.length; i++) {
              const file = files.item(i)
              if (file && file.type.includes('image')) images.push(file)
            }

            const nodes = await Promise.all(
              images.map(async (file) =>
                nodeType.createAndFill({ src: await onUpload(file) })!
              )
            )

            return nodes
          },
        }))
      })
      .use(withoutFormats(commonmark, this.#exclude))
      .use(listener)
      .use(this.#trackCreation)
      .use(history)
      // The config slice stays, so a config that sets the indent size
      // works whether Tab indents or not.
      .use(tabIndent ? indent : indentConfig)
      .use(trailing)
      .use(clipboard)
      .use(uploadConfig)
      .use(withoutFormats(gfm, this.#exclude))
      .use(withoutFormats(footnoteView, this.#exclude))
      .use(focusSelection)
    if (this.#exclude.size > 0)
      this.#editor.use(remarkUnsupportedPlugin.options)
    this.#useUnsupportedLast()
  }

  /// Add a feature to the editor. A feature that works on a format of the
  /// `exclude` option is not added.
  addFeature: {
    <T extends CrepeFeature>(
      feature: DefineFeature<CrepeFeatureConfig[T]>,
      config?: CrepeFeatureConfig[T]
    ): CrepeBuilder
    <C>(feature: DefineFeature<C>, config?: C): CrepeBuilder
  } = (feature: DefineFeature, config?: never) => {
    if (feature.requires?.some((format) => this.#exclude.has(format)))
      return this
    feature(this.#editor, config)
    this.#useUnsupportedLast()
    return this
  }

  /// Create the editor.
  create = async () => {
    // A destroy that failed in its `OnDestroy` status callback ran the
    // cleanup of no plugin, so the creation before it is still tracked.
    // It is seen here, before the status is `OnCreate` again.
    this.#isTracked()
    const call = {}
    this.#calls.add(call)
    try {
      return await this.#editor.create()
    } catch (error) {
      this.#calls.delete(call)
      // When another call still runs, what waits is for its creation.
      // When none does, no creation is left to take it.
      if (this.#calls.size === 0) {
        this.#afterCreate = null
        this.#pendingListeners = []
      }
      throw error
    } finally {
      this.#calls.delete(call)
    }
  }

  /// Destroy the editor.
  destroy = () => {
    // A creation that waits for the editor to be destroyed does not start
    // after this. What was given for it must not go to a later creation,
    // and what is given from now on is for a builder that is not created.
    if (this.#calls.size > 0 && this.#editor.status !== EditorStatus.OnCreate) {
      this.#calls.clear()
      this.#afterCreate = null
      this.#pendingListeners = []
    }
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

  /// Set the texts of the UI, by key. It takes what the `locale` option
  /// takes: a key that is not given gets its English text, also when
  /// the locale before had a text for it.
  ///
  /// It can be called at any time. After the editor is created, the UI
  /// shows the new texts right away: the menus and the tooltips are made
  /// again, and so are the views of the nodes, such as the code blocks
  /// and the images. A menu or a tooltip that is open closes.
  ///
  /// An option of a feature that sets a text, such as `boldLabel`, still
  /// wins over the locale.
  setLocale = (locale: Partial<CrepeLocale>) => {
    this.#locale = resolveLocale(locale)
    const { ctx, status } = this.#editor
    const created = status === EditorStatus.Created
    const creating = status === EditorStatus.OnCreate
    // Without an editor, the next creation starts with the locale. So
    // does a creation whose config has not run yet: the slice that is
    // there then is the one of the editor before it.
    if (!created && !(creating && this.#slicesInjected)) return this
    // The slice can be gone, for example when the host removed it. The
    // next creation then starts with the locale.
    if (!ctx.isInjected(LocaleCtx)) return this
    ctx.set(LocaleCtx, this.#locale)
    if (created || this.#viewReady)
      this.#redrawNodeViews(ctx.get(editorViewCtx))
    return this
  }

  /// Get the name of the theme of the editor. It is `undefined` when no
  /// theme is set.
  get theme(): CrepeThemeName | undefined {
    return this.#theme
  }

  /// Set the theme of the editor, by the name of its theme file. It
  /// takes what the `theme` option takes. `undefined` takes the theme
  /// off, and the theme file that was loaded last applies again.
  ///
  /// It can be called at any time. Before the editor is created, the
  /// editor is created with the theme. After that, the editor shows the
  /// theme right away: only the `data-crepe-theme` attribute of the
  /// `.milkdown` container changes, and nothing is drawn again.
  ///
  /// The CodeMirror feature follows the theme when its `theme` option is
  /// a function.
  setTheme = (name: CrepeThemeName | undefined) => {
    if (name === this.#theme) return this
    this.#theme = name
    const { ctx, status } = this.#editor
    const created = status === EditorStatus.Created
    const creating = status === EditorStatus.OnCreate
    // Without an editor, the next creation starts with the theme. So
    // does a creation whose config has not run yet, as in `setLocale`.
    if (!created && !(creating && this.#slicesInjected)) return this
    // The slice can be gone, as in `setLocale`.
    if (!ctx.isInjected(ThemeCtx)) return this
    // The container is made from the attributes once the view is made.
    if (ctx.isInjected(rootAttrsCtx))
      ctx.update(rootAttrsCtx, (attrs) => withThemeAttribute(attrs, name))
    // A watcher of the attributes can set the theme again. That call has
    // then set the newer theme everywhere.
    if (this.#theme !== name) return this
    const container = ctx.isInjected(rootDOMCtx) ? ctx.get(rootDOMCtx) : null
    if (container) {
      if (name === undefined) container.removeAttribute(themeAttribute)
      else container.setAttribute(themeAttribute, name)
    }
    // Last, so that a watcher sees the container with the new theme.
    ctx.set(ThemeCtx, name)
    return this
  }

  /// @internal
  /// A node view reads its texts when it is made. ProseMirror draws the
  /// document again when the node views of the view are not the ones it
  /// had, so each one is put in a function of its own.
  readonly #redrawNodeViews = (view: EditorView) => {
    const nodeViews: NodeViews = {}
    Object.entries(view.props.nodeViews ?? {}).forEach(([name, current]) => {
      const create = this.#wrappedNodeViews.get(current) ?? current
      const wrapper: NodeViews[string] = (...args) => create(...args)
      this.#wrappedNodeViews.set(wrapper, create)
      nodeViews[name] = wrapper
    })
    view.setProps({ nodeViews })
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
  /// While the editor is being created, also by `editor.create()`, the
  /// markdown waits for the editor view and is then set in the same way
  /// as after the creation. Of several calls before the view is there
  /// only the last one is applied.
  setMarkdown = (markdown: string, options?: SetMarkdownOptions) => {
    const apply = () => {
      this.#editor.action(setMarkdown(markdown, options))
    }
    const { status } = this.#editor
    if (
      status === EditorStatus.Created ||
      (status === EditorStatus.OnCreate && this.#viewReady)
    ) {
      // A markdown that still waits is older than this one.
      this.#afterCreate = null
      apply()
    } else if (this.#isCreating()) {
      // During a creation, the markdown is for that creation only. Its
      // config can be read already, and a recreation that destroys the
      // editor first would keep a config for every later creation.
      this.#afterCreate = { apply, running: this.#isTracked() }
    } else {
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
      const manager = this.#isTracked() ? this.#listenerManager : null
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

/// The attributes of the container with the attribute of the theme.
function withThemeAttribute(
  attrs: Record<string, string>,
  name: string | undefined
) {
  const { [themeAttribute]: _, ...rest } = attrs
  return name === undefined ? rest : { ...rest, [themeAttribute]: name }
}
