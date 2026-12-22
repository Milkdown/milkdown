import { createRequire } from 'node:module'

// getdocs-ts ships its TypeScript source next to its declaration file, and
// TypeScript always resolves the package to the source. The source does not
// pass the strict checks of this repo. Thus we load the package at run time
// and declare the types here. They come from `src/index.d.ts` of getdocs-ts.

type BindingKind =
  | 'class'
  | 'enum'
  | 'enummember'
  | 'interface'
  | 'variable'
  | 'property'
  | 'method'
  | 'typealias'
  | 'typeparam'
  | 'constructor'
  | 'function'
  | 'parameter'
  | 'reexport'

type Loc = {
  file: string
  line: number
  column: number
}

type Binding = {
  kind: BindingKind
  id: string
  description?: string
  loc?: Loc
  abstract?: boolean
  readonly?: boolean
  optional?: boolean
}

export type BindingType = {
  type: string
  typeSource?: string
  typeParamSource?: string
  properties?: { [name: string]: Item }
  instanceProperties?: { [name: string]: Item }
  typeArgs?: readonly BindingType[]
  typeParams?: readonly Param[]
  key?: Param
  signatures?: readonly CallSignature[]
  extends?: BindingType
  construct?: Item
  implements?: readonly BindingType[]
}

export type CallSignature = {
  type: 'function' | 'constructor'
  params: readonly Param[]
  returns?: BindingType
  typeParams?: readonly Param[]
}

export type Param = BindingType & {
  name?: string
  id: string
  kind: 'parameter' | 'typeparam'
  description?: string
  loc?: Loc
  optional?: boolean
  rest?: boolean
  default?: string
}

export type Item = Binding & BindingType

type Getdocs = {
  gather: (spec: { filename: string; basedir?: string }) => {
    [name: string]: Item
  }
}

const require = createRequire(import.meta.url)

export const { gather } = require('getdocs-ts') as Getdocs
