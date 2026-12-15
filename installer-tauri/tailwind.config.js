/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        ink: '#050507',
        'ink-2': '#0c0c11',
        hair: 'rgb(255 255 255 / 0.10)',
        mute: '#8b8b94',
        accent: '#a78bfa',
        'accent-2': '#7c3aed',
      },
      fontFamily: {
        display: ['Inter', 'SF Pro Display', 'system-ui', 'sans-serif'],
      },
      borderRadius: {
        card: '26px',
        pill: '999px',
      },
      backgroundImage: {
        'glass-sheen': 'linear-gradient(180deg, rgb(255 255 255 / 0.06), rgb(255 255 255 / 0.00) 40%)',
      },
      boxShadow: {
        glass: '0 24px 80px rgb(0 0 0 / 0.45), inset 0 1px 0 rgb(255 255 255 / 0.08)',
        'glass-soft': '0 12px 40px rgb(0 0 0 / 0.35), inset 0 1px 0 rgb(255 255 255 / 0.06)',
        'glow-purple': '0 0 0 1px rgb(167 139 250 / 0.18), 0 18px 60px rgb(124 58 237 / 0.12)',
      },
      backdropBlur: {
        glass: '20px',
      },
    },
  },
  plugins: [],
}
