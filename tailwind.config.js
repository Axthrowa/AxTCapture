/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,jsx}", "./client/src/**/*.{js,jsx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Segoe UI Variable"', "Segoe UI", "sans-serif"],
      },
      colors: {
        ink: "#101114",
        panel: "#181a1f",
        line: "rgba(255,255,255,0.08)",
        ember: "#ff5a36",
      },
    },
  },
  plugins: [],
};
