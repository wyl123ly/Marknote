export type ThemeName = 'light' | 'dark' | 'newsprint';

export const CONTENT_THEME: Record<ThemeName, string> = {
  light: 'marknote-light',
  dark: 'marknote-dark',
  newsprint: 'newsprint',
};

export const CODE_THEME: Record<ThemeName, string> = {
  light: 'github',
  dark: 'github-dark',
  newsprint: 'github',
};

export type SaveState = 'idle' | 'dirty' | 'saving' | 'saved' | 'error';

export type Conflict = { path: string; diskContent: string };

export type ExportFormat = 'html' | 'pdf' | 'docx';
