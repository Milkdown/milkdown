import { createSlice } from '@milkdown/kit/ctx'

/// The name of a Crepe theme. It is the name of the file that the theme
/// is imported from, such as `nord-dark` for
/// `@milkdown/crepe/theme/nord-dark.css`. Any other string names a
/// theme of the host: a rule for `.milkdown[data-crepe-theme='<name>']`
/// that sets every variable.
export type CrepeThemeName =
  | 'classic'
  | 'classic-dark'
  | 'nord'
  | 'nord-dark'
  | 'frame'
  | 'frame-dark'
  // A theme of the host. The intersection keeps the names above in the
  // completion of an editor.
  | (string & {})

/// @internal
/// The attribute of the `.milkdown` container that selects the theme.
export const themeAttribute = 'data-crepe-theme'

/// @internal
/// The theme of the editor, from `CrepeBuilderConfig.theme` and
/// `setTheme`. It is `undefined` when no theme is set.
/// ⚠️ Call `useCrepeTheme` to read it.
export const ThemeCtx = createSlice(
  undefined as string | undefined,
  'CrepeThemeCtx'
)
