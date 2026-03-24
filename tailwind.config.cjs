/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./src/renderer/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // All colors now point to CSS variables — both themes work automatically
        bg:       'var(--color-bg)',
        bg2:      'var(--color-bg2)',
        surface:  'var(--color-surface)',
        surface2: 'var(--color-surface2)',
        surface3: 'var(--color-surface3)',
        border:   'var(--color-border)',
        'border-bright': 'var(--color-border-bright)',
        accent:   'var(--color-accent)',
        'accent-hover': 'var(--color-accent-hover)',
        'accent-muted': 'var(--color-accent-muted)',
        coral:    'var(--color-coral)',
        'coral-muted': 'var(--color-coral-muted)',
        success:  'var(--color-success)',
        warning:  'var(--color-warning)',
        danger:   'var(--color-danger)',
        'text-primary':   'var(--color-text-primary)',
        'text-secondary': 'var(--color-text-secondary)',
        'text-muted':     'var(--color-text-muted)',
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', 'sans-serif'],
        mono: ['JetBrains Mono', 'Consolas', 'monospace'],
      },
      borderRadius: {
        'sm': '6px', DEFAULT: '10px', 'md': '12px',
        'lg': '16px', 'xl': '20px', '2xl': '24px',
      },
      boxShadow: {
        'glow':        '0 0 20px rgba(108,99,255,0.25)',
        'glow-strong': '0 0 40px rgba(108,99,255,0.4)',
        'card':        'var(--shadow-card)',
        'card-hover':  'var(--shadow-card-hover)',
      },
      animation: {
        'fade-in':    'fadeIn 0.2s ease-out',
        'slide-up':   'slideUp 0.3s cubic-bezier(0.16,1,0.3,1)',
        'pulse-glow': 'pulseGlow 2s ease-in-out infinite',
        'shimmer':    'shimmer 1.8s ease-in-out infinite',
      },
      keyframes: {
        fadeIn:    { '0%': { opacity:'0' }, '100%': { opacity:'1' } },
        slideUp:   { '0%': { opacity:'0', transform:'translateY(12px)' }, '100%': { opacity:'1', transform:'translateY(0)' } },
        pulseGlow: { '0%,100%': { boxShadow:'0 0 20px rgba(108,99,255,0.25)' }, '50%': { boxShadow:'0 0 40px rgba(108,99,255,0.5)' } },
        shimmer:   { '0%': { backgroundPosition:'-200% 0' }, '100%': { backgroundPosition:'200% 0' } },
      },
    },
  },
  plugins: [],
}
