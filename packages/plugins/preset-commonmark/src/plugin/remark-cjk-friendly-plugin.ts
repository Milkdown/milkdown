import type { Handle } from 'mdast-util-to-markdown'

import { $remark } from '@milkdown/utils'
import { defaultHandlers } from 'mdast-util-to-markdown'
import { cjkFriendlyAttention } from 'mdast-util-to-markdown-cjk-friendly/phrasing'
import { cjkFriendlyExtension } from 'micromark-extension-cjk-friendly'

import { attentionHandler, withMeta } from '../__internal__'

type Extension = { handlers?: Record<string, Handle | undefined> }

const strong = cjkFriendlyAttention(attentionHandler('strong', 2))
const emphasis = cjkFriendlyAttention(attentionHandler('emphasis', 1))

// The library checks the markers with its own rules once one of its
// handlers ran for a document. It has no handler that does only that, so
// this one writes nothing.
const useCjkRules = cjkFriendlyAttention(
  Object.assign((() => '') as Handle, {
    attention: attentionHandler('strong', 2).attention,
  })
)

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
export const remarkCjkFriendlyPlugin = $remark(
  'remarkCjkFriendly',
  () =>
    function () {
      const data = this.data() as {
        micromarkExtensions?: unknown[]
        toMarkdownExtensions?: Extension[]
      }
      data.micromarkExtensions ??= []
      data.micromarkExtensions.push(cjkFriendlyExtension())

      data.toMarkdownExtensions ??= []
      // The rules have to be in place before any text is written, so set
      // them when the root is written, and then let the handler that an
      // earlier plugin has for the root write it.
      const writeRoot = data.toMarkdownExtensions.reduce<Handle>(
        (handle, extension) => extension.handlers?.root ?? handle,
        defaultHandlers.root
      )
      const root: Handle = (node, parent, state, info) => {
        useCjkRules(node, parent, state, info)
        return writeRoot(node, parent, state, info)
      }
      data.toMarkdownExtensions.push({ handlers: { root, strong, emphasis } })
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
