# Development Workflow

> We use [corepack with pnpm](https://pnpm.io/installation#using-corepack) for development.
> Please make sure you have node.js, npm installed and corepack enabled.

After cloning Milkdown, run `pnpm install` to install dependencies.

1. Run `pnpm build`.
2. Run `pnpm start` in one terminal to see storybook.

# Commands

You can run several commands:

- `pnpm clear` remove all build dist.
- `pnpm test:unit` runs unit test.
- `pnpm test:e2e` runs e2e test.
- `pnpm test:e2e:debug` runs e2e test with UI.
- `pnpm test:lint` checks the code style.
- `pnpm test:tsc` runs typescript type checks.
- `pnpm build` runs build for all packages.
- `pnpm commit` runs commit with git hooks.

# Package Layers

Each package can use only the packages in the layers below it.

| Layer | Package       | It has                                                                      | It must not have                                                           |
| ----- | ------------- | --------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| 0     | `exception`   | `MilkdownError` and the error codes of layers 0 to 2                        | The error codes of a plugin                                                |
| 0     | `prose`       | ProseMirror, and tools that need only ProseMirror                           | Markdown, `ctx`, an algorithm for one plugin only                          |
| 1     | `ctx`         | Slices, timers, `Ctx`, the plugin types                                     | ProseMirror, markdown                                                      |
| 1     | `transformer` | All the algorithms between markdown and a document                          | `ctx`, the editor, module-level state, logic for one node                  |
| 2     | `core`        | The lifecycle of the editor, the wiring of layer 1 to one editor, protocols | A markdown algorithm, the implementation of a protocol, logic for one node |
| 3     | `utils`       | The API for plugin authors, and the operations on an editor                 | Code that builds again what `core` owns                                    |
| 4+    | The rest      | All other code                                                              | Access to the internals of `core`                                          |

`core` is wiring and protocols, not algorithms: code that works without a
`ctx` does not belong in `core`. A protocol is the exception: it can have
types, constants and small pure functions.

The lint checks the imports of layers 0 to 3. Three more rules have no
automatic check:

- Only `core` builds the ProseMirror state of the editor. Other code
  changes `prosePluginsCtx`, `leadingProsePluginsCtx` or
  `suppressedProsePluginsCtx`, and calls the state manager in
  `editorStateManagerCtx`.
- A step of the boot has no private way to the other steps. What a step
  needs from another step is a public slice, so a plugin can use it too.
- A slice for a value that exists only while the editor runs has no
  default value: use `createLazySlice`. A default value is never an
  object that has state.
- `packages/core/src/protocol/index.ts` has the rules for a new protocol.

# Comments

A comment must earn its place. Follow these rules:

- Write a comment only for what the code cannot show: a constraint, an invariant, a reason, an upstream or browser bug, a non-obvious order of operations.
- Do not narrate the next line. Do not restate a name that the code already carries.
- Do not record process history, for example "previously" or "per review feedback". Git history owns that. A regression test may state the bug it pins, in one sentence.
- Write one concrete action in a `TODO`. Add the issue number when one exists: `TODO(#2463)`.
- `///` is the public API reference. `builddocs` publishes it into `docs/api`. Keep every fact in it accurate.

Write every comment in plain English, in the style of [ASD-STE100](https://www.asd-ste100.org/):

- Give one idea to one sentence. Keep a sentence to 25 words or fewer.
- Use the active voice and the present tense. Use the imperative for an instruction.
- Do not use an em dash. Use a period, a colon, or a comma.
- Do not use the first person: "we", "our", "let's".
- Use a list when a sentence carries more than three items.
- Wrap at 80 columns, to match `printWidth` in `.oxfmtrc.json`.

# AI-Generated Pull Requests

Do not use an AI tool to scan this repository and open fix pull requests in
bulk. This rule applies to pull requests for edge cases that no user reported.

The rule covers these cases:

- An AI tool finds edge cases in the code, and you open a pull request for
  each one.
- You open many small fix pull requests for cases that do not occur in real
  use.
- You submit AI-generated code that you did not run, and you cannot tell what
  it does.

The maintainers close these pull requests without review. The author is banned
from the repository at once, with no warning.

You can use AI tools to help you write a change. These conditions apply:

- The change fixes a real problem. Link the issue or show how a user hits it.
- You know what the change does and why it fixes the problem.
- You tested the change yourself, and you can answer review questions about it.

# Pre Check

Before you create a pull request, please check the following todo:

- Pre commit hooks passed, please don't ignore it.
- `pnpm test` passed.

# License

By contributing to Milkdown, you agree that your contributions will be licensed under its MIT license.
