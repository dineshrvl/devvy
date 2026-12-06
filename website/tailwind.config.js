const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/** Same tokens, fonts and emerald accent as studio/tailwind.config.js. */
/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono Variable"', 'JetBrains Mono', 'ui-monospace', 'Menlo', 'monospace'],
      },
      fontSize: { '2xs': ['11px', '16px'] },
      colors: {
        canvas: v('canvas'), panel: v('panel'), raised: v('raised'), hover: v('hover'),
        line: v('line'), 'line-strong': v('line-strong'),
        fg: v('fg'), 'fg-muted': v('fg-muted'), 'fg-subtle': v('fg-subtle'),
        accent: v('accent'), 'accent-fg': v('accent-fg'),
        ok: v('ok'), warn: v('warn'), danger: v('danger'), info: v('info'),
      },
      boxShadow: {
        pop: '0 12px 32px -8px rgb(0 0 0 / 0.35), 0 0 0 1px rgb(var(--line-strong) / 1)',
        window: '0 30px 80px -20px rgb(0 0 0 / 0.45), 0 0 0 1px rgb(var(--line-strong) / 1)',
      },
      maxWidth: { site: '1200px' },
    },
  },
  plugins: [],
};
