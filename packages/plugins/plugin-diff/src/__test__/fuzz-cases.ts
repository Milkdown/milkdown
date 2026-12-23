import type { Setup } from './test-utils'

import { random } from './test-utils'

const BLOCKS = [
  '# Title',
  '## Sub heading',
  'Alpha text',
  'Beta *em* text',
  'Gamma',
  'Delta **bold** end',
  '- one\n- two',
  '- one\n- three',
  '- one\n  - nested a\n  - nested b',
  '- [ ] todo item\n- [x] done item',
  '1. first\n2. second',
  '***',
  '```js\nconst a = 1\n```',
  '```\nplain\n```',
  '> a quote',
  '> # Quote head\n>\n> quote body',
  '| a | b |\n| - | - |\n| 1 | 2 |',
]

const YAML = [
  '---\ntitle: a\n---',
  '---\ntitle: b\ntags: [x, y]\n---',
  '---\n---',
]
const TOML = ['+++\ntitle = "a"\n+++', '+++\ntitle = "b"\n+++']

/// A pair of markdown documents for a review, and the setup of the
/// editor.
export interface FuzzCase {
  seed: number
  original: string
  target: string
  setup: Setup
}

function pick<T>(next: () => number, list: readonly T[]): T {
  return list[Math.floor(next() * list.length)]!
}

function body(next: () => number): string[] {
  const count = 1 + Math.floor(next() * 5)
  return Array.from({ length: count }, () => pick(next, BLOCKS))
}

/// Change the inside of a block: a word gets longer, the last item of a
/// list gets empty, or a paragraph in a quote or a list becomes a
/// heading or a code block.
function edit(next: () => number, block: string): string {
  const roll = next()
  if (roll < 0.15 && /^> [a-z]/.test(block))
    return block.replace(/^> [^\n]*/, '> ```\n> code\n> ```')
  if (roll < 0.15 && /^- [a-z]/.test(block))
    return block.replace(/^- [^\n]*/, '- ```\n  code\n  ```')
  if (roll < 0.3 && /^(- |> )(?!#)/.test(block))
    return block.replace(/^(- |> )/, '$1# ')
  if (roll < 0.5 && /\n- [^\n]+$/.test(block))
    return block.replace(/\n- [^\n]+$/, '\n-')
  const words = Array.from(block.matchAll(/[a-z]{2,}/g))
  if (words.length === 0) return block
  const word = pick(next, words)
  const at = word.index! + word[0].length
  return `${block.slice(0, at)}z${block.slice(at)}`
}

/// Change the blocks of `blocks` at random: keep, edit, replace, drop
/// or insert after. The result has one block at least.
function mutate(next: () => number, blocks: string[]): string[] {
  const result: string[] = []
  if (next() < 0.15) result.push(pick(next, BLOCKS))
  for (const block of blocks) {
    const roll = next()
    if (roll < 0.4) result.push(block)
    else if (roll < 0.6) result.push(edit(next, block))
    else if (roll < 0.75) result.push(pick(next, BLOCKS))
    else if (roll < 0.87) continue
    else result.push(block, pick(next, BLOCKS))
  }
  if (result.length === 0) result.push(pick(next, BLOCKS))
  return result
}

/// The frontmatter of the target: the same, another value, none, or one
/// more. With TOML, the format can change too.
function mutateMatter(
  next: () => number,
  matter: string | null,
  formats: string[]
): string | null {
  const all = formats.includes('toml') ? [...YAML, ...TOML] : YAML
  const roll = next()
  if (matter == null) return roll < 0.6 ? pick(next, all) : null
  if (roll < 0.3) return matter
  if (roll < 0.6) return null
  return pick(
    next,
    all.filter((m) => m !== matter)
  )
}

const join = (matter: string | null, blocks: string[]) =>
  `${[...(matter == null ? [] : [matter]), ...blocks].join('\n\n')}\n`

/// Make a review case from `seed`. The text of a frontmatter is in the
/// markdown also when the editor has no frontmatter plugin. It is then a
/// thematic break and a setext heading, or text.
export function makeCase(seed: number, setup: Setup = {}): FuzzCase {
  const next = random(seed)
  const formats = setup.formats ?? ['yaml']
  const all = formats.includes('toml') ? [...YAML, ...TOML] : YAML
  const matter = next() < 0.5 ? pick(next, all) : null
  const blocks = body(next)
  return {
    seed,
    original: join(matter, blocks),
    target: join(mutateMatter(next, matter, formats), mutate(next, blocks)),
    setup,
  }
}

/// How a run reviews the chunks: accept all, reject all, or a mix, one
/// chunk at a time and in a random order. `first` and `last` accept the
/// first or the last chunk each time.
export type FuzzMode = 'accept' | 'reject' | 'mixed' | 'first' | 'last'

export const MODES: FuzzMode[] = ['accept', 'reject', 'mixed', 'first', 'last']
