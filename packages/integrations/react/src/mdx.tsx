import type { ComponentType, FC, ReactNode } from 'react'

import React, {
  Component,
  useCallback,
  useContext,
  useEffect,
  useState,
} from 'react'
import { createPortal } from 'react-dom'

import { editorInfoContext } from './use-get-editor'

/// The value of an attribute of an MDX element, as `@milkdown/plugin-mdx`
/// gives it: a string for `title="x"`, `true` for an attribute with no
/// value, and the source of an expression for `count={3}`.
export type MdxPropValue = string | true | { expression: string }

/// The props of a React component that shows an MDX element in the
/// editor.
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
  contentRef: (element: HTMLElement | null) => void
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
  component: ComponentType<MdxComponentProps>
  props: MdxComponentProps
}

/// @internal
/// The views of MDX elements that are in an editor now. The provider
/// shows each of them in its own element.
export class MdxPortalStore {
  #portals: readonly MdxPortal[] = []
  #nextKey = 0
  readonly #listeners = new Set<() => void>()

  readonly subscribe = (listener: () => void) => {
    this.#listeners.add(listener)
    return () => {
      this.#listeners.delete(listener)
    }
  }

  readonly get = () => this.#portals

  #set(portals: readonly MdxPortal[]) {
    this.#portals = portals
    this.#listeners.forEach((listener) => listener())
  }

  readonly render = (
    component: ComponentType<MdxComponentProps>,
    { name, props, spreads, inline }: MdxRenderContext
  ): MdxRendered => {
    const key = this.#nextKey++
    const dom = document.createElement(inline ? 'span' : 'div')
    const contentDOM = document.createElement(inline ? 'span' : 'div')
    // The editor needs the content at once, and React shows the component
    // later. The component moves the content to its place then.
    dom.append(contentDOM)

    const contentRef = (element: HTMLElement | null) => {
      // A component that lets go of the ref gives the content back: it
      // is before the elements of the component again, and not in an
      // element that is gone.
      const parent = element ?? dom
      if (contentDOM.parentNode === parent) return
      if (element) element.append(contentDOM)
      else dom.prepend(contentDOM)
    }
    const portal: MdxPortal = {
      key,
      dom,
      component,
      props: { name, props, spreads, inline, contentRef },
    }
    this.#set([...this.#portals, portal])

    return {
      dom,
      contentDOM,
      update: (props, spreads) => {
        this.#set(
          this.#portals.map((item) =>
            item.key === key
              ? { ...item, props: { ...item.props, props, spreads } }
              : item
          )
        )
      },
      destroy: () => {
        this.#set(this.#portals.filter((item) => item.key !== key))
      },
    }
  }
}

interface MdxBoundaryProps {
  /// The props of the component. A component that failed is tried again
  /// when they change.
  props: MdxComponentProps
  children: ReactNode
}

interface MdxBoundaryState {
  failed: boolean
  props: MdxComponentProps
}

/// A component that fails shows nothing. The error does not reach the
/// editor and the other components.
class MdxBoundary extends Component<MdxBoundaryProps, MdxBoundaryState> {
  static getDerivedStateFromError(): Partial<MdxBoundaryState> {
    return { failed: true }
  }

  static getDerivedStateFromProps(
    { props }: MdxBoundaryProps,
    state: MdxBoundaryState
  ): Partial<MdxBoundaryState> | null {
    return props === state.props ? null : { failed: false, props }
  }

  override state: MdxBoundaryState = { failed: false, props: this.props.props }

  override componentDidCatch(error: unknown) {
    console.error(
      `[Milkdown]: The component of the MDX element \`${this.props.props.name}\` failed.`,
      error
    )
  }

  override render() {
    return this.state.failed ? null : this.props.children
  }
}

/// @internal
export const MdxPortals: FC<{ store: MdxPortalStore }> = ({ store }) => {
  // Not `useSyncExternalStore`: React 17 does not have it.
  const [portals, setPortals] = useState(store.get)
  useEffect(() => {
    const read = () => setPortals(store.get())
    // A view can be made before this runs.
    read()
    return store.subscribe(read)
  }, [store])

  return (
    <>
      {portals.map(({ key, dom, component: Component, props }) =>
        createPortal(
          <MdxBoundary props={props}>
            <Component {...props} />
          </MdxBoundary>,
          dom,
          String(key)
        )
      )}
    </>
  )
}

/// Show MDX elements in the editor with React components. The hook gives
/// a function that makes the `render` of a component in
/// `mdxComponentsConfig` from a React component. It must be used under a
/// `MilkdownProvider`.
///
/// The components are shown in the tree of the provider, so they read
/// the same contexts as the rest of the app.
///
/// ```tsx
/// const Callout: FC<MdxComponentProps> = ({ props, contentRef }) => (
///   <div className="callout" data-variant={String(props.type ?? 'info')}>
///     <div ref={contentRef} />
///   </div>
/// )
///
/// const MilkdownEditor: FC = () => {
///   const render = useMdxComponentRender()
///   useEditor((root) =>
///     Editor.make()
///       .config((ctx) => {
///         ctx.set(rootCtx, root)
///         ctx.update(mdxComponentsConfig.key, (prev) => ({
///           ...prev,
///           components: {
///             ...prev.components,
///             Callout: { content: 'block', render: render(Callout) },
///           },
///         }))
///       })
///       .use(commonmark)
///       .use(mdx)
///   )
///   return <Milkdown />
/// }
/// ```
export function useMdxComponentRender() {
  const { mdxPortals } = useContext(editorInfoContext)

  return useCallback(
    (component: ComponentType<MdxComponentProps>): MdxRender =>
      (context) =>
        mdxPortals.render(component, context),
    [mdxPortals]
  )
}
