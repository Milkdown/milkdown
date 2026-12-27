import { createSlice, type Ctx } from '@milkdown/kit/ctx'

import type { CrepeFeature } from '../feature'
import type { CrepeBuilder } from './builder'
import type { CrepeLocale } from './locale'

/// @internal
/// The feature flags context.
/// ⚠️ In most cases, call `useCrepeFeatures` to get the features.
export const FeaturesCtx = createSlice([] as CrepeFeature[], 'FeaturesCtx')

/// @internal
/// Whether Tab indents, from `CrepeBuilderConfig.tabIndent`. Features
/// that bind Tab read it.
export const TabIndentCtx = createSlice(true, 'CrepeTabIndentCtx')

/// @internal
/// The crepe editor context.
/// ⚠️ In most cases, call `useCrepe` to get the crepe editor instance.
export const CrepeCtx = createSlice({} as CrepeBuilder, 'CrepeCtx')

/// The crepe editor context.
/// Use this context to access the crepe editor instance inside a
/// Milkdown plugin.
/// ```ts
/// import { crepeCtx } from '@milkdown/crepe'
/// const plugin = (ctx: Ctx) => {
///   return () => {
///     const crepe = useCrepe(ctx)
///     crepe.setReadonly(true)
///   }
/// }
/// ```
export function useCrepe(ctx: Ctx) {
  // The string form keeps the slice out of more than one bundle entry.
  return ctx.get<CrepeBuilder, 'CrepeCtx'>('CrepeCtx')
}

/// Check the enabled FeatureFlags
/// ```ts
/// import { useCrepeFeatures } from '@milkdown/crepe'
/// const plugin = (ctx: Ctx) => {
///   const features = useCrepeFeatures(ctx)
///   if (features.get().includes(CrepeFeature.CodeMirror)) {
///     // Do something with CodeMirror
///   }
/// }
/// ```
export function useCrepeFeatures(ctx: Ctx) {
  // The string form keeps the slice out of more than one bundle entry.
  return ctx.use<CrepeFeature[], 'FeaturesCtx'>('FeaturesCtx')
}

/// The texts of the editor, by key: the English texts with the texts of
/// `CrepeBuilderConfig.locale` over them. Use it to word what a plugin
/// adds to the UI in the language of the editor.
/// ```ts
/// import { useCrepeLocale } from '@milkdown/crepe'
/// const plugin = (ctx: Ctx) => {
///   const locale = useCrepeLocale(ctx)
///   const label = locale['format.bold']
/// }
/// ```
export function useCrepeLocale(ctx: Ctx) {
  // The string form keeps the slice out of more than one bundle entry.
  return ctx.get<CrepeLocale, 'CrepeLocaleCtx'>('CrepeLocaleCtx')
}

/// @internal
/// Call `fn` each time the locale of the editor is set with `setLocale`.
/// It gives back a function that stops the calls. The watchers of a
/// creation go away with it: each creation has its own slice.
/// An error of `fn` is logged and goes no further. The features take the
/// new locale one after the other, and one that fails, for example in a
/// renderer of the host, must not leave the others with the old texts.
export function onCrepeLocale(ctx: Ctx, fn: (locale: CrepeLocale) => void) {
  return ctx
    .use<CrepeLocale, 'CrepeLocaleCtx'>('CrepeLocaleCtx')
    .on((locale) => {
      // A listener can set the locale again. The listeners after it are
      // then called for the new locale first and for this one after, so
      // a locale that is not the current one any more is left out.
      if (useCrepeLocale(ctx) !== locale) return
      try {
        fn(locale)
      } catch (error) {
        console.error(error)
      }
    })
}

/// The name of the theme of the editor, from `CrepeBuilderConfig.theme`
/// and `setTheme`. It is `undefined` when no theme is set.
/// The slice is there once the configs ran, so a plugin reads it in its
/// runner, after `ConfigReady`.
/// ```ts
/// import { useCrepeTheme } from '@milkdown/crepe'
/// import { ConfigReady } from '@milkdown/kit/core'
/// const plugin: MilkdownPlugin = (ctx) => async () => {
///   await ctx.wait(ConfigReady)
///   const dark = useCrepeTheme(ctx)?.endsWith('-dark')
/// }
/// ```
export function useCrepeTheme(ctx: Ctx) {
  // The string form keeps the slice out of more than one bundle entry.
  return ctx.get<string | undefined, 'CrepeThemeCtx'>('CrepeThemeCtx')
}

/// Call `fn` each time the theme of the editor is set with `setTheme`.
/// It gives back a function that stops the calls. The watchers of a
/// creation go away with it: each creation has its own slice.
/// An error of `fn` is logged and goes no further, as in `onCrepeLocale`.
/// Call it after `ConfigReady`, as `useCrepeTheme`.
/// ```ts
/// import { onCrepeTheme } from '@milkdown/crepe'
/// import { ConfigReady } from '@milkdown/kit/core'
/// const plugin: MilkdownPlugin = (ctx) => async () => {
///   await ctx.wait(ConfigReady)
///   onCrepeTheme(ctx, (name) => {
///     // Update what depends on the theme.
///   })
/// }
/// ```
export function onCrepeTheme(ctx: Ctx, fn: (name: string | undefined) => void) {
  // The name that `fn` got last. When a listener sets the theme again,
  // the slice gives the new name to the listeners after it twice: once
  // for the new theme and once more for the theme before it.
  let last: { name: string | undefined } | null = null
  return ctx
    .use<string | undefined, 'CrepeThemeCtx'>('CrepeThemeCtx')
    .on((name) => {
      // A listener can set the theme again. Then a name that is not the
      // current one any more is left out, as in `onCrepeLocale`.
      if (useCrepeTheme(ctx) !== name) return
      if (last && last.name === name) return
      last = { name }
      try {
        fn(name)
      } catch (error) {
        console.error(error)
      }
    })
}

/// @internal
export function crepeFeatureConfig(feature: CrepeFeature) {
  return (ctx: Ctx) => {
    useCrepeFeatures(ctx).update((features) => {
      if (features.includes(feature)) {
        return features
      }
      return [...features, feature]
    })
  }
}
