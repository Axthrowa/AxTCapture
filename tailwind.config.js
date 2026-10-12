/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Segoe UI Variable"', "Segoe UI", "sans-serif"],
      },
      colors: {
        // Tek tema (Medal düzeni): nötr koyu gri yüzeyler + limon yeşili vurgu.
        // Eski sayfalardaki lacivert "slate" ve mor "indigo" sınıfları bu tonlara eşlenir.
        slate: {
          50: "#f6f6f7", 100: "#ececee", 200: "#dcdce0", 300: "#c2c2c8", 400: "#9898a0",
          500: "#6e6e76", 600: "#4d4d54", 700: "#36363c", 800: "#26262b", 850: "#1d1d21",
          900: "#18181b", 950: "#111113",
        },
        indigo: {
          50: "#f8fde6", 100: "#effbc9", 200: "#e1f799", 300: "#d3f561", 400: "#c6f432",
          500: "#b8e826", 600: "#c6f432", 700: "#a9d41c", 800: "#536b10", 900: "#2c3a0a", 950: "#1a2305",
        },
        ink: "#101114",
        panel: "#181a1f",
        line: "rgba(255,255,255,0.08)",
        ember: "#ff5a36",
      },
    },
  },
  plugins: [],
};
