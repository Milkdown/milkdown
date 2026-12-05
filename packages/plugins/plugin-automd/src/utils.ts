import type { Node } from '@milkdown/prose/model'

import type { SyncNodePlaceholder } from './config'

import {
  asterisk,
  asteriskHolder,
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
export function keepLink(str: string) {
  let text = str
  for (const regexp of [keepLinkRegexp, keepAutolinkRegexp]) {
    let match = text.match(regexp)
    while (match && match.groups) {
      const { span } = match.groups
      // A callback, since a URL may hold a replacement pattern such as `$&`.
      text = text.replace(regexp, () => span as string)

      match = text.match(regexp)
    }
  }
  return text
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
