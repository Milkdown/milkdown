import type { Mark, Node } from '@milkdown/prose/model'

import type { $Ctx } from '../$ctx'

import { $ctx } from '../$ctx'
import { PluginKind, setKind } from '../kind'

/// @internal
export type $NodeAttr = $Ctx<
  (node: Node) => Record<string, any>,
  `${string}Attr`
>

/// Create a slice which contains the attributes for node schema.
export const $nodeAttr = (
  name: string,
  value: (node: Node) => Record<string, any> = () => ({})
): $NodeAttr => setKind($ctx(value, `${name}Attr`), PluginKind.Attr, name)

/// @internal
export type $MarkAttr = $Ctx<
  (node: Mark) => Record<string, any>,
  `${string}Attr`
>

/// Create a slice which contains the attributes for mark schema.
export const $markAttr = (
  name: string,
  value: (mark: Mark) => Record<string, any> = () => ({})
): $MarkAttr => setKind($ctx(value, `${name}Attr`), PluginKind.Attr, name)
