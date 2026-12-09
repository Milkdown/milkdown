import type { Ctx } from '@milkdown/ctx'
import type { Node } from '@milkdown/prose/model'
import type { NodeViewConstructor } from '@milkdown/prose/view'

import { $view } from '@milkdown/utils'

import type {
  MdxComponentRender,
  MdxComponentRendered,
  MdxJsxAttributeNode,
} from './types'

import { withMeta } from './__internal__/with-meta'
import { attributesToProps } from './attributes'
import { componentSpecOf, mdxComponentsConfig } from './config'
import { mdxJsxFlowSchema, mdxJsxTextSchema } from './schema'

const sourceOf = (name: string | null, attributes: MdxJsxAttributeNode[]) => {
  const parts = attributes.map((attribute) => {
    if (attribute.type === 'mdxJsxExpressionAttribute')
      return `{${attribute.value}}`
    const { name, value } = attribute
    if (value === null) return name
    if (typeof value === 'string') return `${name}=${JSON.stringify(value)}`
    return `${name}={${value.value}}`
  })
  return `<${[name ?? '', ...parts].join(' ')}>`
}

/// The view of a component that the editor does not know: the tag as it
/// is written, and the content. It writes the attributes as text, never
/// as HTML.
export const defaultMdxComponentRender: MdxComponentRender = ({
  name,
  props,
  spreads,
  inline,
}) => {
  const dom = document.createElement(inline ? 'span' : 'div')
  dom.classList.add('milkdown-mdx-jsx')
  dom.dataset.name = name ?? ''

  const label = document.createElement(inline ? 'span' : 'div')
  label.classList.add('milkdown-mdx-jsx-label')
  label.setAttribute('contenteditable', 'false')

  const contentDOM = document.createElement(inline ? 'span' : 'div')
  contentDOM.classList.add('milkdown-mdx-jsx-content')

  const write: MdxComponentRendered['update'] = (props, spreads) => {
    const attributes: MdxJsxAttributeNode[] = [
      ...Object.keys(props).map((key): MdxJsxAttributeNode => {
        const value = props[key]!
        return {
          type: 'mdxJsxAttribute',
          name: key,
          value:
            value === true
              ? null
              : typeof value === 'string'
                ? value
                : {
                    type: 'mdxJsxAttributeValueExpression',
                    value: value.expression,
                  },
        }
      }),
      ...spreads.map((value): MdxJsxAttributeNode => ({
        type: 'mdxJsxExpressionAttribute',
        value,
      })),
    ]
    label.textContent = sourceOf(name, attributes)
  }
  write(props, spreads)

  dom.append(label, contentDOM)
  return { dom, contentDOM, update: write }
}

const attributesOf = (node: Node) =>
  node.attrs.attributes as MdxJsxAttributeNode[]

const createView =
  (ctx: Ctx, inline: boolean): NodeViewConstructor =>
  (initialNode) => {
    let node = initialNode
    const config = ctx.get(mdxComponentsConfig.key)
    const name = node.attrs.name as string | null
    const render =
      componentSpecOf(config, name)?.render ??
      config.fallback ??
      defaultMdxComponentRender

    const rendered = render({
      name,
      ...attributesToProps(attributesOf(node)),
      inline,
      ctx,
    })
    const { dom, contentDOM } = rendered
    dom.dataset.type = inline ? 'mdx-jsx-text' : 'mdx-jsx-flow'

    return {
      dom,
      contentDOM,
      update: (next) => {
        if (next.type !== node.type || next.attrs.name !== name) return false

        if (next.attrs.attributes !== node.attrs.attributes) {
          // A view that cannot take new attributes is made again.
          if (!rendered.update) return false
          const { props, spreads } = attributesToProps(attributesOf(next))
          rendered.update(props, spreads)
        }
        node = next
        return true
      },
      // A view may change its own elements at any time. Only what is in
      // the content is the document.
      ignoreMutation: (mutation) =>
        mutation.type !== 'selection' &&
        !(contentDOM && contentDOM.contains(mutation.target)),
      destroy: () => rendered.destroy?.(),
    }
  }

/// The view of a JSX element between blocks. It shows the element with
/// the `render` of its component in `mdxComponentsConfig`.
export const mdxJsxFlowView = $view(mdxJsxFlowSchema.node, (ctx) =>
  createView(ctx, false)
)

withMeta(mdxJsxFlowView, {
  displayName: 'NodeView<mdxJsxFlow>',
  group: 'Mdx',
})

/// The view of a JSX element in a line of text. It shows the element
/// with the `render` of its component in `mdxComponentsConfig`.
export const mdxJsxTextView = $view(mdxJsxTextSchema.node, (ctx) =>
  createView(ctx, true)
)

withMeta(mdxJsxTextView, {
  displayName: 'NodeView<mdxJsxText>',
  group: 'Mdx',
})
