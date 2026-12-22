import { describe, expect, it } from 'vitest'

import type { FrontmatterIssue, FrontmatterOptions } from '..'

import { findFrontmatterIssues, getFrontmatter } from '..'
import { remarkFrontmatterPlugin } from '../remark'
import { ROUND_TRIP_CASES, ROUND_TRIP_FENCES, withEditor } from './test-utils'

const custom = { type: 'custom', fence: { open: '<<<', close: '>>>' } }

const fence = (line: number, from: number, to: number): FrontmatterIssue => ({
  kind: 'fence',
  line,
  from,
  to,
})

describe('findFrontmatterIssues', () => {
  // The command takes a text only when the function finds no issue.
  it.each(ROUND_TRIP_CASES)(
    'agrees with the command: %s',
    (_, options, format, value, accepted) => {
      const issues = findFrontmatterIssues(options, format, value)
      expect(issues).not.toBeNull()
      expect(issues!.length === 0).toBe(accepted)
    }
  )

  it.each<[string, FrontmatterOptions, string, string, FrontmatterIssue[]]>([
    ['an empty text', ['yaml'], 'yaml', '', []],
    ['a plain text', ['yaml'], 'yaml', 'a: 1\nb: 2', []],
    ['a closing fence', ['yaml'], 'yaml', 'a: 1\n---\nb: 2', [fence(1, 5, 8)]],
    ['only a closing fence', ['yaml'], 'yaml', '---', [fence(0, 0, 3)]],
    ['a fence on the first line', ['yaml'], 'yaml', '---\na', [fence(0, 0, 3)]],
    ['a fence on the last line', ['yaml'], 'yaml', 'a\n---', [fence(1, 2, 5)]],
    ['a fence with spaces', ['yaml'], 'yaml', 'a\n---   ', [fence(1, 2, 8)]],
    ['a fence with a tab', ['yaml'], 'yaml', 'a\n---\t\nb', [fence(1, 2, 6)]],
    ['a fence after CR', ['yaml'], 'yaml', 'a\r---\rb', [fence(1, 2, 5)]],
    ['a fence after CRLF', ['yaml'], 'yaml', 'a\r\n---\r\nb', [fence(1, 3, 6)]],
    [
      'two fences',
      ['yaml'],
      'yaml',
      '---\na\n---\n\n# New\n',
      [fence(0, 0, 3), fence(2, 6, 9)],
    ],
    ['four dashes', ['yaml'], 'yaml', 'a\n----\nb', []],
    ['an indented fence', ['yaml'], 'yaml', 'a\n ---\nb', []],
    ['a fence with text after', ['yaml'], 'yaml', 'a\n--- b', []],
    ['a fence in a line', ['yaml'], 'yaml', 'a ---\nb---', []],
    ['the TOML fence in YAML', ['yaml', 'toml'], 'yaml', '+++', []],
    ['the YAML fence in TOML', ['yaml', 'toml'], 'toml', '---', []],
    [
      'the TOML fence in TOML',
      ['yaml', 'toml'],
      'toml',
      'a\n+++ \nb',
      [fence(1, 2, 6)],
    ],
    [
      'the closing fence of a custom matter',
      [custom],
      'custom',
      'a\n>>>\nb',
      [fence(1, 2, 5)],
    ],
    ['the opening fence of a custom matter', [custom], 'custom', '<<<', []],
    ['a CRLF at the end', ['yaml'], 'yaml', 'a\r\n', []],
    ['a CR at the start', ['yaml'], 'yaml', '\ra', []],
    [
      'a CR at the end',
      ['yaml'],
      'yaml',
      'a\r',
      [{ kind: 'cr', from: 1, to: 2 }],
    ],
    ['only a CR', ['yaml'], 'yaml', '\r', [{ kind: 'cr', from: 0, to: 1 }]],
    [
      'two U+0000',
      ['yaml'],
      'yaml',
      'a\u0000b\u0000',
      [
        { kind: 'nul', from: 1, to: 2 },
        { kind: 'nul', from: 3, to: 4 },
      ],
    ],
    [
      'all the issues, in the order of the text',
      ['yaml'],
      'yaml',
      'a\u0000\n---\r',
      [
        { kind: 'nul', from: 1, to: 2 },
        fence(1, 3, 6),
        { kind: 'cr', from: 6, to: 7 },
      ],
    ],
  ])('finds %s', (_, options, format, value, issues) => {
    expect(findFrontmatterIssues(options, format, value)).toEqual(issues)
  })

  it('gives null for a format that is not in the options', () => {
    expect(findFrontmatterIssues(['yaml'], 'toml', 'a')).toBeNull()
    expect(findFrontmatterIssues('yaml', 'yaml', 'a')).toEqual([])
  })

  // The parser closes the frontmatter at the first fence that the
  // function finds.
  it.each([
    ['yaml', 'a: 1\n---\nb: 2'],
    ['yaml', '---\nb: 2'],
    ['yaml', 'a\r\n---  \r\nb'],
    ['toml', 'a = 1\n+++\nb = 2'],
  ])('finds the line where the %s frontmatter ends', async (format, value) => {
    const options: FrontmatterOptions = ['yaml', 'toml']
    const [first] = findFrontmatterIssues(options, format, value)!
    expect(first?.kind).toBe('fence')
    const [open, close] = ROUND_TRIP_FENCES[format]!
    const read = await withEditor(
      `${open}\n${value}\n${close}\n\nbody\n`,
      (editor) => editor.action(getFrontmatter()),
      {
        config: (ctx) => ctx.set(remarkFrontmatterPlugin.options.key, options),
      }
    )
    // The text before the line, without its line ending.
    const before = value.slice(0, first!.from).replace(/(\r\n|\r|\n)$/, '')
    expect(read).toEqual({ format, value: before })
  })
})
