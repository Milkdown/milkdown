import type { Ctx } from '@milkdown/ctx'

/// The value of a JSX attribute, as `mdast-util-mdx-jsx` has it: a string
/// for `title="x"`, `null` for an attribute with no value, and an
/// expression for `count={3}`.
export type MdxJsxAttributeValue =
  | string
  | null
  | { type: 'mdxJsxAttributeValueExpression'; value: string }

/// A JSX attribute, as `mdast-util-mdx-jsx` has it. The nodes keep their
/// attributes in this form, so the serializer can hand them back.
export type MdxJsxAttributeNode =
  | { type: 'mdxJsxAttribute'; name: string; value: MdxJsxAttributeValue }
  /// A spread such as `{...rest}`. The value is the text in the braces.
  | { type: 'mdxJsxExpressionAttribute'; value: string }

/// The value of an attribute as a component gets it. The editor runs no
/// code of the document, so an expression is the text of its source.
export type MdxPropValue = string | true | { expression: string }

/// What an editor of attributes needs to know about one of them.
export interface MdxPropSpec {
  type: 'string' | 'number' | 'boolean' | 'enum' | 'expression'
  /// The values of an `enum`.
  options?: readonly string[]
  default?: MdxPropValue
  required?: boolean
  label?: string
}

/// What the parser said about a piece of text that is not valid MDX.
export interface MdxInvalidError {
  /// The message of the parser, in English, without the place of the
  /// error.
  reason: string
  /// What kind of error it is, such as `unexpected-eof`, when the parser
  /// says.
  ruleId?: string
  /// The package that raised the error, such as
  /// `micromark-extension-mdx-jsx`, when the parser says.
  source?: string
}

/// The options for the `mdx_invalid` node.
export interface MdxInvalidConfig {
  /// The message of an `mdx_invalid` node, from what the parser said. It
  /// defaults to the `reason`. It runs while the document is parsed, so
  /// it must not call the parser of the same editor.
  formatMessage: (error: MdxInvalidError) => string
  /// Whether a node is read again while it is typed in. Typing here is a
  /// change to the text of the node while the selection is in the node.
  /// It is `true` by default: the node is replaced as soon as its text is
  /// valid. With `false` the node the selection is in is never replaced.
  /// The plugin still keeps track of it, and reads it again when the
  /// selection leaves the node or the focus leaves the editor.
  upgradeWhileTyping: boolean
}

/// What a component view gets to render with.
export interface MdxComponentRenderContext {
  /// The name of the component. `null` for a fragment `<>`.
  name: string | null
  /// The attributes that have a name. The values come from the document,
  /// so they are not safe to use as HTML.
  props: Record<string, MdxPropValue>
  /// The spread attributes, as source text.
  spreads: readonly string[]
  /// Whether the component is in a line of text.
  inline: boolean
  ctx: Ctx
}

/// What a component view gives back.
export interface MdxComponentRendered {
  /// The element of the component. The editor sets `data-type` on it, so
  /// keep a value of the component in another attribute.
  dom: HTMLElement
  /// The element that the editor puts the children of the component in.
  /// A view without it shows no children.
  contentDOM?: HTMLElement
  /// Called when the attributes change. A view without it is made again.
  update?: (
    props: Record<string, MdxPropValue>,
    spreads: readonly string[]
  ) => void
  destroy?: () => void
}

/// Make the view of a component in the editor.
export type MdxComponentRender = (
  context: MdxComponentRenderContext
) => MdxComponentRendered

/// A component that the editor knows.
export interface MdxComponentSpec {
  /// Whether the component takes children, and of which kind.
  content: 'none' | 'block' | 'inline'
  props?: Record<string, MdxPropSpec>
  /// The view of the component. Without it the component gets the view
  /// of a component that is not known.
  render?: MdxComponentRender
  label?: string
  icon?: string
  description?: string
}

/// The components that an editor knows.
export interface MdxComponentsConfig {
  components: Record<string, MdxComponentSpec>
  /// The view of a component that is not in `components`.
  fallback?: MdxComponentRender
}
