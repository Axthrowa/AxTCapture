/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        brand: {
          50: '#eef2ff',
          400: '#818cf8',
          500: '#6366f1',
          600: '#4f46e5',
          700: '#4338ca',
          accent: '#06b6d4',
          kill: '#10b981',    // Emerald Green
          death: '#ef4444',   // Crimson Red
          assist: '#f59e0b',  // Amber
          headshot: '#06b6d4',// Cyan
          ace: '#eab308'      // Gold
        },
        slate: {
          850: '#151c2c',
          900: '#0f172a',
          950: '#090d16'
        }
      },
      fontFamily: {
        sans: ['Inter', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['JetBrains Mono', 'Fira Code', 'monospace']
      }
    },
  },
  plugins: [],
}
