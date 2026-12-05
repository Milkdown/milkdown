export const linkRegexp = /\[([^\]]+)]\([^\s\]]+\)/

export const emailCandidateRegexp =
  /^[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z0-9.-]+$/

export const trailingPunctuationRegexp = /[.,:;!?\s\u2042\u2234\u2205]+$/

// A link whose text is a URL: `[https://example.com](href)`.
export const keepLinkRegexp =
  /\[(?<span>((www|https:\/\/|http:\/\/)[^\s\]]+))]\((?<url>[^\s\]]+)\)/g

// A URL that the serializer wrote as an autolink: `<https://example.com>`.
export const keepAutolinkRegexp = /<(?<span>(https:\/\/|http:\/\/)[^\s<>]+)>/g

// A code span: a run of backticks, up to the next run of the same length.
// A backtick after a backslash is a literal backtick and opens nothing.
export const codeSpanRegexp = /(?<![`\\])(`+)(?!`)[\s\S]*?(?<!`)\1(?!`)/g

export function punctuationRegexp(holePlaceholder: string) {
  return new RegExp(`\\\\(?=[^\\w\\s${holePlaceholder}\\\\]|_)`, 'g')
}

const ZERO_WIDTH_SPACE = '\u200B'

export const asterisk = `${ZERO_WIDTH_SPACE}*`
export const asteriskHolder = `${ZERO_WIDTH_SPACE}＊`
export const underline = `${ZERO_WIDTH_SPACE}_`
export const underlineHolder = `${ZERO_WIDTH_SPACE}⎽`
