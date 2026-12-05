import type { Node } from '@milkdown/prose/model'

import type { SyncNodePlaceholder } from './config'

import {
  asterisk,
  asteriskHolder,
  codeSpanRegexp,
  keepAutolinkRegexp,
  keepLinkRegexp,
  punctuationRegexp,
  underline,
  underlineHolder,
} from './regexp'

// Turn a link whose text is a URL back into the bare URL, so that the parser
// reads the URL again together with what is typed next to it. The serializer
// writes such a link as `[url](href)`, or as `<url>` when the text and the
// href are the same. Text typed right after a link is outside the link, so
// both forms have to give way to the text that follows them.
//
// The text of a code span is literal and stays as it is.
export function keepLink(str: string) {
  // Most lines hold no link. They need no scan for code spans.
  if (!str.includes('](') && !str.includes('<http')) return str

  let text = ''
  let last = 0
  for (const code of str.matchAll(codeSpanRegexp)) {
    text += keepLinkOutsideCode(str.slice(last, code.index)) + code[0]
    last = code.index + code[0].length
  }
  return text + keepLinkOutsideCode(str.slice(last))
}

// One pass for each form. The callback keeps a URL literal: in a replacement
// string, a pattern such as `$&` would stand for the match.
function keepLinkOutsideCode(text: string) {
  return text
    .replace(keepLinkRegexp, (...args) => spanOf(args))
    .replace(keepAutolinkRegexp, (...args) => spanOf(args))
}

// The named groups are the last argument of a replace callback.
function spanOf(args: unknown[]): string {
  return (args.at(-1) as { span: string }).span
}

export function mergeSlash(str: string) {
  return str
    .replaceAll(/\\\\\*/g, asterisk)
    .replaceAll(/\\\\_/g, underline)
    .replaceAll(asterisk, asteriskHolder)
    .replaceAll(underline, underlineHolder)
}

export function swap(text: string, first: number, last: number) {
  const arr = text.split('')
  const temp = arr[first]
  if (arr[first] && arr[last]) {
    arr[first] = arr[last] as string
    arr[last] = temp as string
  }
  return arr.join('').toString()
}

export function replacePunctuation(holePlaceholder: string) {
  return (text: string) => text.replace(punctuationRegexp(holePlaceholder), '')
}

export function calculatePlaceholder(placeholder: SyncNodePlaceholder) {
  return (text: string) => {
    const index = text.indexOf(placeholder.hole)
    const left = text.charAt(index - 1)
    const right = text.charAt(index + 1)
    const notAWord = /[^\w]|_/

    // No character to the right: the hole ends the text.
    if (!right) return placeholder.punctuation

    // No character to the left: the hole starts the text.
    if (!left) return placeholder.char

    if (notAWord.test(left) && notAWord.test(right))
      return placeholder.punctuation

    return placeholder.char
  }
}

export function calcOffset(node: Node, from: number, placeholder: string) {
  let offset = from
  let find = false
  node.descendants((n) => {
    if (find) return false
    if (!n.textContent.includes(placeholder)) {
      offset += n.nodeSize
      return false
    }
    if (n.isText) {
      const i = n.text?.indexOf(placeholder)
      if (i != null && i >= 0) {
        find = true
        offset += i
        return false
      }
    }

    // enter the node
    offset += 1
    return true
  })
  return offset
}
