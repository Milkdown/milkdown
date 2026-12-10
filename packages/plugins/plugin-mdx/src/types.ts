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
