import type { AgentSessionMode } from '@milkdown/kit/plugin/agent'

import type { AgentScriptStep } from './scripted-agent'

import { findBlock, findRef, sectionSize } from './scripted-agent'

/// The document of the agent stories.
export const agentDocument = `# Release notes

Milkdown is a plugin driven WYSIWYG markdown editor.

## Install

Run the command below in your project.

\`\`\`sh
pnpm add @milkdown/crepe
\`\`\`

## Usage

Create an editor with \`new Crepe()\`, then call \`create\`.

The editor has a toolbar, a slash menu and a block handle.

## Feedback

Open an issue on GitHub.
`

/// What the story does as the user, between two calls of the agent.
export interface AgentScriptUser {
  /// Type `text` at the end of the top-level block `ref`, as the user.
  readonly type: (ref: string, text: string) => void
}

export interface AgentScript {
  readonly id: string
  readonly title: string
  readonly mode: AgentSessionMode
  /// What the script shows, and what to do after it.
  readonly description: string
  readonly steps: (user: AgentScriptUser) => AgentScriptStep[]
}

/// The ref of the block with `needle` in the last result of
/// `get_outline`.
const outlineRef = (needle: string) => (last: (tool?: string) => string) =>
  findRef(last('get_outline'), needle)

export const agentScripts: AgentScript[] = [
  {
    id: 'edit-section',
    title: 'Read a section, edit and insert',
    mode: 'review',
    description:
      'The agent reads the outline and the Usage section, edits a block and inserts a list. Then it stops. The document does not change. Click Review in the indicator to see the diff, then accept or reject the changes.',
    steps: () => [
      { tool: 'get_outline' },
      {
        tool: 'read_document',
        input: ({ last }) => ({
          from: outlineRef('## Usage')(last),
          max_chars: sectionSize(last('get_outline'), '## Usage'),
        }),
      },
      {
        tool: 'edit_block',
        input: ({ last }) => ({
          block: findRef(last('read_document'), 'Create an editor'),
          old_text: 'then call `create`',
          new_text: 'then call `await crepe.create()`',
        }),
      },
      {
        tool: 'insert_blocks',
        input: ({ last }) => ({
          after: findRef(last('read_document'), 'block handle'),
          markdown:
            '- Call `getMarkdown` to read the content.\n- Call `setReadonly` to lock the editor.',
        }),
      },
    ],
  },
  {
    id: 'stale',
    title: 'Stale block',
    mode: 'review',
    description:
      'The agent reads the Install section. Then the user changes a block of it. The replace_blocks call of the agent gets a stale error with the current content, and the agent calls again with a change that keeps the text of the user.',
    steps: (user) => [
      { tool: 'get_outline' },
      {
        tool: 'read_document',
        input: ({ last }) => ({
          from: outlineRef('## Install')(last),
          max_chars: sectionSize(last('get_outline'), '## Install'),
        }),
      },
      {
        host: 'The user types " Use pnpm, npm or yarn." in the paragraph of the Install section.',
        run: ({ last }) =>
          user.type(
            findRef(last('read_document'), 'Run the command'),
            ' Use pnpm, npm or yarn.'
          ),
      },
      {
        tool: 'replace_blocks',
        input: ({ last }) => ({
          from: findRef(last('read_document'), 'Run the command'),
          markdown: 'Run this command in the root of your project.',
        }),
      },
      {
        // The stale error has the current markdown of the block. Keep the
        // text of the user.
        tool: 'replace_blocks',
        input: ({ last }) => {
          const block = findBlock(last('replace_blocks'), 'Run the command')
          return {
            from: block.ref,
            markdown: block.text.replace(
              'Run the command below in your project.',
              'Run this command in the root of your project.'
            ),
          }
        },
      },
    ],
  },
  {
    id: 'conflict',
    title: 'Conflict with the user',
    mode: 'review',
    description:
      'The agent edits two blocks. Then the user types in one of them, so the change of the agent there is dropped, and the count goes down. The next tool result tells the agent, and the agent reads the block again and edits it again.',
    steps: (user) => [
      { tool: 'get_outline' },
      {
        tool: 'read_document',
        input: ({ last }) => ({ from: outlineRef('## Usage')(last) }),
      },
      {
        tool: 'edit_block',
        input: ({ last }) => ({
          block: findRef(last('read_document'), 'Open an issue'),
          old_text: 'Open an issue on GitHub.',
          new_text: 'Open an issue or a discussion on GitHub.',
        }),
      },
      {
        tool: 'edit_block',
        input: ({ last }) => ({
          block: findRef(last('read_document'), 'block handle'),
          old_text: 'a slash menu',
          new_text: 'a slash menu, a link tooltip',
        }),
      },
      {
        host: 'The user types " Thank you!" in the paragraph of the Feedback section.',
        run: ({ last }) =>
          user.type(
            findRef(last('read_document'), 'Open an issue'),
            ' Thank you!'
          ),
      },
      {
        // The result starts with the notice of the dropped change.
        tool: 'read_document',
        input: ({ last }) => {
          const ref = findRef(last('read_document'), 'Open an issue')
          return { from: ref, to: ref }
        },
      },
      {
        tool: 'edit_block',
        input: ({ last }) => ({
          block: findRef(last('read_document'), 'Open an issue'),
          old_text: 'Open an issue on GitHub.',
          new_text: 'Open an issue or a discussion on GitHub.',
        }),
      },
    ],
  },
  {
    id: 'direct',
    title: 'Direct mode and undo',
    mode: 'direct',
    description:
      'Each write of the agent changes the document at once. The session uses proseHistoryAdapter, so each write is one undo step. Click in the editor and press Mod+Z to undo the changes one call at a time. With the readonly arg, each write returns an editor_locked error, and the document does not change.',
    steps: () => [
      { tool: 'get_outline' },
      {
        tool: 'edit_block',
        input: ({ last }) => ({
          block: outlineRef('# Release notes')(last),
          old_text: 'Release notes',
          new_text: 'Release notes for version 8',
        }),
      },
      {
        tool: 'read_document',
        input: ({ last }) => ({
          from: outlineRef('## Feedback')(last),
          max_chars: sectionSize(last('get_outline'), '## Feedback'),
        }),
      },
      {
        tool: 'delete_blocks',
        input: ({ last }) => ({
          from: findRef(last('read_document'), '## Feedback'),
          to: findRef(last('read_document'), 'Open an issue'),
        }),
      },
      {
        tool: 'insert_blocks',
        input: ({ last }) => ({
          after: findRef(last('get_outline'), '# Release notes'),
          markdown: '> This version needs Node.js 20 or later.',
        }),
      },
    ],
  },
]
