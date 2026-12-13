import type { Component, ComponentPublicInstance, PropType } from 'vue'

import { Teleport, defineComponent, h, inject, markRaw, shallowRef } from 'vue'

import { editorInfoCtxKey } from './consts'

/// The value of an attribute of an MDX element, as `@milkdown/plugin-mdx`
/// gives it: a string for `title="x"`, `true` for an attribute with no
/// value, and the source of an expression for `count={3}`.
export type MdxPropValue = string | true | { expression: string }

/// The props of a Vue component that shows an MDX element in the editor.
export interface MdxComponentProps {
  /// The name of the element. `null` for a fragment `<>`.
  name: string | null
  /// The attributes that have a name. The values come from the document,
  /// so they are not safe to use as HTML.
  props: Record<string, MdxPropValue>
  /// The spread attributes, as source text.
  spreads: readonly string[]
  /// Whether the element is in a line of text.
  inline: boolean
  /// The `ref` of the element that holds the children of the MDX element.
  /// The editor keeps the children there. A component that does not use
  /// it has the children before its own elements.
  contentRef: (element: Element | ComponentPublicInstance | null) => void
}

/// What the view of an MDX element gets, as `@milkdown/plugin-mdx` gives
/// it.
export interface MdxRenderContext {
  name: string | null
  props: Record<string, MdxPropValue>
  spreads: readonly string[]
  inline: boolean
}

/// What the view of an MDX element gives back.
export interface MdxRendered {
  dom: HTMLElement
  contentDOM: HTMLElement
  update: (
    props: Record<string, MdxPropValue>,
    spreads: readonly string[]
  ) => void
  destroy: () => void
}

/// A function that fits the `render` of a component in
/// `mdxComponentsConfig`.
export type MdxRender = (context: MdxRenderContext) => MdxRendered

interface MdxPortal {
  key: number
  dom: HTMLElement
  component: Component
  props: MdxComponentProps
}

/// @internal
/// The views of MDX elements that are in an editor now. The provider
/// shows each of them in its own element.
export class MdxPortalStore {
  readonly portals = shallowRef<readonly MdxPortal[]>([])
  #nextKey = 0

  readonly render = (
    component: Component,
    { name, props, spreads, inline }: MdxRenderContext
  ): MdxRendered => {
    const key = this.#nextKey++
    const dom = document.createElement(inline ? 'span' : 'div')
    const contentDOM = document.createElement(inline ? 'span' : 'div')
    // The editor needs the content at once, and Vue shows the component
    // later. The component moves the content to its place then.
    dom.append(contentDOM)

    const contentRef: MdxComponentProps['contentRef'] = (element) => {
      // A component that lets go of the ref gives the content back: it
      // is before the elements of the component again, and not in an
      // element that is gone.
      const host = element instanceof HTMLElement ? element : null
      if (contentDOM.parentNode === (host ?? dom)) return
      if (host) host.append(contentDOM)
      else dom.prepend(contentDOM)
    }
    const portal: MdxPortal = {
      key,
      dom,
      component: markRaw(component),
      props: { name, props, spreads, inline, contentRef },
    }
    this.portals.value = [...this.portals.value, portal]

    return {
      dom,
      contentDOM,
      update: (props, spreads) => {
        this.portals.value = this.portals.value.map((item) =>
          item.key === key
            ? { ...item, props: { ...item.props, props, spreads } }
            : item
        )
      },
      destroy: () => {
        this.portals.value = this.portals.value.filter(
          (item) => item.key !== key
        )
      },
    }
  }
}

/// @internal
export const MdxPortals = defineComponent({
  name: 'MilkdownMdxPortals',
  props: {
    store: { type: Object as PropType<MdxPortalStore>, required: true },
  },
  setup: (props) => () =>
    props.store.portals.value.map(({ key, dom, component, props }) =>
      h(Teleport, { key, to: dom }, [h(component, { ...props })])
    ),
})

/// Show MDX elements in the editor with Vue components. It gives a
/// function that makes the `render` of a component in
/// `mdxComponentsConfig` from a Vue component. It must be used in the
/// `setup` of a component under a `MilkdownProvider`.
///
/// The components are shown in the tree of the provider, so they get
/// what the app provides.
///
/// The component gets the props of `MdxComponentProps`. Give `contentRef`
/// as the `ref` of the element that holds the children.
///
/// ```tsx
/// const Callout = defineComponent({
///   props: ['name', 'props', 'spreads', 'inline', 'contentRef'],
///   setup: (props) => () => (
///     <div class="callout" data-variant={String(props.props.type ?? 'info')}>
///       <div ref={props.contentRef} />
///     </div>
///   ),
/// })
///
/// const MilkdownEditor = defineComponent({
///   setup() {
///     const render = useMdxComponentRender()
///     useEditor((root) =>
///       Editor.make()
///         .config((ctx) => {
///           ctx.set(rootCtx, root)
///           ctx.update(mdxComponentsConfig.key, (prev) => ({
///             ...prev,
///             components: {
///               ...prev.components,
///               Callout: { content: 'block', render: render(Callout) },
///             },
///           }))
///         })
///         .use(commonmark)
///         .use(mdx)
///     )
///     return () => <Milkdown />
///   },
/// })
/// ```
export function useMdxComponentRender() {
  const { mdxPortals } = inject(editorInfoCtxKey)!

  return (component: Component): MdxRender =>
    (context) =>
      mdxPortals.render(component, context)
}
