/** `ThemeProvider` + `useTheme()` ([S04] S7.1): components read colours and glyphs only from here. */
import { createContext, type ReactNode, useContext } from 'react';
import { createTheme, resolveTheme, type Theme } from './engine.js';
import { type Glyphs, glyphsFor, spinnerFrames } from './glyphs.js';

export interface ThemeContextValue {
  theme: Theme;
  glyphs: Glyphs;
  spinner: readonly string[];
  /** `--plain` / `ui.plain`: no box drawing, prefixed announcements ([S03] §9). */
  plain: boolean;
  /** Links as OSC 8 hyperlinks (terminal supports them). */
  hyperlinks: boolean;
  /** `ui.codeLineNumbers`: line numbers in code blocks. */
  codeLineNumbers: boolean;
}

export interface UiOptions {
  asciiOnly?: boolean;
  reducedMotion?: boolean;
  plain?: boolean;
  hyperlinks?: boolean;
  codeLineNumbers?: boolean;
}

export function themeContextValue(theme: Theme, ui: UiOptions = {}): ThemeContextValue {
  return {
    theme,
    glyphs: glyphsFor(ui),
    spinner: spinnerFrames(ui),
    plain: ui.plain ?? false,
    hyperlinks: ui.hyperlinks ?? false,
    codeLineNumbers: ui.codeLineNumbers ?? false,
  };
}

const ThemeContext = createContext<ThemeContextValue>(
  themeContextValue(createTheme(resolveTheme('samcode-dark'), 'truecolor')),
);

export function ThemeProvider(props: { value: ThemeContextValue; children: ReactNode }) {
  return <ThemeContext.Provider value={props.value}>{props.children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeContextValue {
  return useContext(ThemeContext);
}
