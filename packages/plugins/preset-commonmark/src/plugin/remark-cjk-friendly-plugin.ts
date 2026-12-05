import type { Handle } from 'mdast-util-to-markdown'

import { $remark } from '@milkdown/utils'
import { defaultHandlers } from 'mdast-util-to-markdown'
import { cjkFriendlyAttention } from 'mdast-util-to-markdown-cjk-friendly/phrasing'
import { cjkFriendlyExtension } from 'micromark-extension-cjk-friendly'

import type { MarkerContext } from '../__internal__'

import { attentionHandler, markerContextOf, withMeta } from '../__internal__'

type Extension = {
  extensions?: Extension[]
  handlers?: Record<string, Handle | undefined>
}

// The nodes that set the rules of the library when they are written.
type Entry = 'root' | 'paragraph' | 'heading'

// The handler that remark takes for a node from a list of extensions. A
// later extension wins, and the handlers of an extension win over the
// ones of the extensions inside it.
const findHandler = (
  extensions: Extension[],
  type: Entry
): Handle | undefined =>
  extensions.reduce<Handle | undefined>(
    (handle, extension) =>
      extension.handlers?.[type] ??
      findHandler(extension.extensions ?? [], type) ??
      handle,
    undefined
  )

// The handlers of the library for strong nodes and emphasis nodes. They
// share the marker context of the processor with `remarkMarker`, so a
// mark keeps its marker the same way.
const cjkHandlers = (context: MarkerContext) => ({
  strong: cjkFriendlyAttention(attentionHandler('strong', 2, context)),
  emphasis: cjkFriendlyAttention(attentionHandler('emphasis', 1, context)),
  // The library checks the markers with its own rules once one of its
  // handlers ran for a document. It has no handler that does only that,
  // so this one writes nothing.
  useCjkRules: cjkFriendlyAttention(
    Object.assign((() => '') as Handle, {
      attention: attentionHandler('strong', 2, context).attention,
    })
  ),
})

/// This plugin makes a strong mark and an emphasis mark work next to
/// Chinese, Japanese and Korean text.
///
/// In CommonMark a marker with punctuation on one side and a letter on
/// the other does not open or close. CJK text has no spaces between
/// words, so this is common: a mark that ends in a fullwidth colon and
/// has text right after it is not a mark. Without this plugin the
/// serializer writes the letter after such a mark as a character
/// reference, which every parser reads back but is hard to read in the
/// markdown.
///
/// With this plugin the parser follows the rules of
/// [markdown-cjk-friendly](https://github.com/tats-u/markdown-cjk-friendly),
/// which let a marker next to a CJK character open and close, and the
/// serializer leaves the text as it is where these rules read it back.
///
/// It is not part of the `commonmark` preset, because the markdown it
/// writes is only read back in full by a parser with the same rules:
///
/// ```typescript
/// Editor.make().use(commonmark).use(remarkCjkFriendlyPlugin)
/// ```
///
/// Add it after the presets. It keeps the marker of a node the same way
/// `remarkMarker` does, and it takes over the handlers of `remarkMarker`
/// for strong and emphasis nodes.
///
/// It sets its rules when a root, a paragraph or a heading is written,
/// and then calls the handler that an earlier plugin has for that node.
/// When handlers in `remarkStringifyOptionsCtx` replace all three, the
/// serializer writes character references as it does without the plugin.
export const remarkCjkFriendlyPlugin = $remark(
  'remarkCjkFriendly',
  () =>
    function () {
      const data = this.data() as {
        micromarkExtensions?: unknown[]
        toMarkdownExtensions?: Extension[]
        markerContext?: MarkerContext
      }
      const { strong, emphasis, useCjkRules } = cjkHandlers(
        markerContextOf(data)
      )
      data.micromarkExtensions ??= []
      data.micromarkExtensions.push(cjkFriendlyExtension())

      const extensions = (data.toMarkdownExtensions ??= [])
      // The rules have to be in place before any text is written, so set
      // them when the root is written, and then let the handler that an
      // earlier plugin has for the root write it. A root handler in
      // `remarkStringifyOptionsCtx` wins over this one, so a paragraph
      // and a heading set the rules the same way.
      const withCjkRules = (type: Entry): Handle => {
        const write = findHandler(extensions, type) ?? defaultHandlers[type]
        return (node, parent, state, info) => {
          useCjkRules(node, parent, state, info)
          return write(node, parent, state, info)
        }
      }
      extensions.push({
        handlers: {
          root: withCjkRules('root'),
          paragraph: withCjkRules('paragraph'),
          heading: withCjkRules('heading'),
          strong,
          emphasis,
        },
      })
    }
)

withMeta(remarkCjkFriendlyPlugin.plugin, {
  displayName: 'Remark<remarkCjkFriendlyPlugin>',
  group: 'Remark',
})

withMeta(remarkCjkFriendlyPlugin.options, {
  displayName: 'RemarkConfig<remarkCjkFriendlyPlugin>',
  group: 'Remark',
})
