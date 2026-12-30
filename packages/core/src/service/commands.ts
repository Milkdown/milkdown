import type { Ctx, SliceType } from '@milkdown/ctx'
import type { Command } from '@milkdown/prose/state'

import { Container, createLazySlice, createSlice } from '@milkdown/ctx'
import { callCommandBeforeEditorView } from '@milkdown/exception'
import { chainCommands } from '@milkdown/prose/commands'

import { editorViewCtx } from './atoms'

/// @internal
export type Cmd<T = undefined> = (payload?: T) => Command

/// @internal
export type CmdKey<T = undefined> = SliceType<Cmd<T>>

type InferParams<T> = T extends CmdKey<infer U> ? U : never

/// A chainable command helper.
export interface CommandChain {
  /// Run the command chain.
  run: () => boolean
  /// Add an inline command to the chain.
  inline: (command: Command) => CommandChain
  /// Add a registered command to the chain.
  pipe: {
    <T extends CmdKey<any>>(
      slice: string,
      payload?: InferParams<T>
    ): CommandChain
    <T>(slice: CmdKey<T>, payload?: T): CommandChain
    (slice: string | CmdKey<any>, payload?: any): CommandChain
  }
}

/// The command manager. This manager will manage all commands in editor.
/// Generally, you don't need to use this manager directly. You can use the
/// `$command` and `$commandAsync` in `@milkdown/utils` to create and call a
/// command.
export class CommandManager {
  /// @internal
  #container = new Container()

  /// @internal
  #ctx: Ctx | null = null

  /// @internal
  setCtx = (ctx: Ctx) => {
    this.#ctx = ctx
  }

  get ctx() {
    return this.#ctx
  }

  /// Register a command into the manager.
  create<T>(meta: CmdKey<T>, value: Cmd<T>) {
    const slice = meta.create(this.#container.sliceMap)
    slice.set(value)
    return slice
  }

  /// Get a command from the manager.
  get<T extends CmdKey<any>>(slice: string): Cmd<InferParams<T>>
  get<T>(slice: CmdKey<T>): Cmd<T>
  get(slice: string | CmdKey<any>): Cmd<any>
  get(slice: string | CmdKey<any>): Cmd<any> {
    return this.#container.get(slice).get()
  }

  /// The keys of the commands that are in the manager, as strings.
  names(): string[] {
    return [...this.#container.sliceMap.values()].map((x) => x.type.name)
  }

  /// Remove a command from the manager.
  remove(slice: string): void
  remove<T>(slice: CmdKey<T>): void
  remove(slice: string | CmdKey<any>): void
  remove(slice: string | CmdKey<any>): void {
    return this.#container.remove(slice)
  }

  /// Call a registered command.
  call<T extends CmdKey<any>>(slice: string, payload?: InferParams<T>): boolean
  call<T>(slice: CmdKey<T>, payload?: T): boolean
  call(slice: string | CmdKey<any>, payload?: any): boolean
  call(slice: string | CmdKey<any>, payload?: any): boolean {
    if (this.#ctx == null) throw callCommandBeforeEditorView()

    const cmd = this.get(slice)
    const command = cmd(payload)
    const view = this.#ctx.get(editorViewCtx)
    return command(view.state, view.dispatch, view)
  }

  /// Call an inline command.
  inline(command: Command) {
    if (this.#ctx == null) throw callCommandBeforeEditorView()
    const view = this.#ctx.get(editorViewCtx)
    return command(view.state, view.dispatch, view)
  }

  /// Create a command chain. All commands added by `pipe` will be run in order
  /// until one of them returns `true`.
  chain = (): CommandChain => {
    if (this.#ctx == null) throw callCommandBeforeEditorView()
    const ctx = this.#ctx
    const commands: Command[] = []
    const get = this.get.bind(this)

    const chains: CommandChain = {
      run: () => {
        const chained = chainCommands(...commands)
        const view = ctx.get(editorViewCtx)
        return chained(view.state, view.dispatch, view)
      },
      inline: (command: Command) => {
        commands.push(command)
        return chains
      },
      pipe: pipe.bind(this),
    }

    function pipe<T extends CmdKey<any>>(
      slice: string,
      payload?: InferParams<T>
    ): typeof chains
    function pipe<T>(slice: CmdKey<T>, payload?: T): typeof chains
    function pipe(slice: string | CmdKey<any>, payload?: any): typeof chains
    function pipe(slice: string | CmdKey<any>, payload?: any) {
      const cmd = get(slice)
      commands.push(cmd(payload))
      return chains
    }

    return chains
  }
}

/// Create a command key, which is a slice type that contains a command.
export function createCmdKey<T = undefined>(key = 'cmdKey'): CmdKey<T> {
  return createSlice((() => () => false) as Cmd<T>, key)
}

/// A slice which contains the command manager.
export const commandsCtx = createLazySlice<CommandManager, 'commands'>(
  'commands'
)
