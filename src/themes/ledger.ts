import {defineTheme} from '@astryxdesign/core/theme';

/** Ledger: warm paper, forest ink, marigold highlight. Same palette the app already uses. */
export const ledgerTheme = defineTheme({
  name: 'ledger',
  typography: {
    scale: {base: 16, ratio: 1.2},
    body: {family: 'Inter Variable', fallbacks: 'Inter, ui-sans-serif, system-ui, sans-serif'},
    heading: {family: 'Instrument Serif', fallbacks: 'Georgia, serif', weight: 'normal'},
  },
  radius: {base: 4, multiplier: 1},
  tokens: {
    '--color-accent': ['#1f5c44', '#51936f'],
    '--color-on-accent': ['#fffdf8', '#0e2d22'],
    '--color-background-body': ['#eee9dd', '#0d1411'],
    '--color-background-surface': ['#fffdf8', '#16201b'],
    '--focus-outline-color': 'var(--color-accent)',
  },
  components: {
    button: {
      base: {borderRadius: 'var(--radius-element)', fontWeight: 'var(--font-weight-medium)', letterSpacing: '0'},
      'variant:secondary': {borderWidth: '1px', borderStyle: 'solid', borderColor: 'var(--color-border)', backgroundColor: 'var(--color-background-surface)'},
    },
  },
});
export const colorModes = ['light', 'dark'];
