import animate from 'tailwindcss-animate';

const v = (name) => `rgb(var(--${name}) / <alpha-value>)`;

/** @type {import('tailwindcss').Config} */
export default {
  darkMode: ['class'],
  content: ['./index.html', './src/**/*.{ts,tsx,js,jsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', 'system-ui', 'sans-serif'],
        mono: ['"JetBrains Mono Variable"', 'JetBrains Mono', 'ui-monospace', 'Menlo', 'monospace'],
      },
      fontSize: { '2xs': ['11px', '16px'] },
      colors: {
        // studio tokens
        canvas: v('canvas'), panel: v('panel'), raised: v('raised'), hover: v('hover'),
        line: v('line'), 'line-strong': v('line-strong'),
        fg: v('fg'), 'fg-muted': v('fg-muted'), 'fg-subtle': v('fg-subtle'),
        accent: v('accent'), 'accent-fg': v('accent-fg'),
        ok: v('ok'), warn: v('warn'), danger: v('danger'), info: v('info'),
        // shadcn tokens used by carried-over devvy components
        border: 'hsl(var(--border))', input: 'hsl(var(--input))', ring: 'hsl(var(--ring))',
        background: 'hsl(var(--background))', foreground: 'hsl(var(--foreground))',
        primary: { DEFAULT: 'hsl(var(--primary))', foreground: 'hsl(var(--primary-foreground))' },
        secondary: { DEFAULT: 'hsl(var(--secondary))', foreground: 'hsl(var(--secondary-foreground))' },
        destructive: { DEFAULT: 'hsl(var(--destructive))', foreground: 'hsl(var(--destructive-foreground))' },
        muted: { DEFAULT: 'hsl(var(--muted))', foreground: 'hsl(var(--muted-foreground))' },
        popover: { DEFAULT: 'hsl(var(--popover))', foreground: 'hsl(var(--popover-foreground))' },
        card: { DEFAULT: 'hsl(var(--card))', foreground: 'hsl(var(--card-foreground))' },
      },
      borderRadius: { lg: 'var(--radius)', md: 'calc(var(--radius) - 2px)', sm: 'calc(var(--radius) - 4px)' },
      boxShadow: { pop: '0 12px 32px -8px rgb(0 0 0 / 0.5), 0 0 0 1px rgb(var(--line-strong) / 1)' },
    },
  },
  plugins: [animate],
};
