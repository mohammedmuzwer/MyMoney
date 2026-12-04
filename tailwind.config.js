/** @type {import('tailwindcss').Config} */
// Colours point at the CSS variables in src/index.css (the design tokens).
const v = (name) => `var(--${name})`;

export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        bg: v("bg"),
        surface: v("surface"),
        "surface-2": v("surface-2"),
        "surface-3": v("surface-3"),
        line: v("border"),
        "line-strong": v("border-strong"),
        ink: v("text"),
        "ink-2": v("text-2"),
        "ink-3": v("text-3"),
        primary: v("primary"),
        "primary-hover": v("primary-hover"),
        "on-primary": v("on-primary"),
        accent: v("accent"),
        "accent-bg": v("accent-bg"),
        "on-hero": v("on-hero"),
        "on-hero-2": v("on-hero-2"),
        "hero-2": v("hero-2"),
        "hero-track": v("hero-track"),
        "hero-gold": v("hero-gold"),
        "hero-spent": v("hero-spent"),
        "hero-invest": v("hero-invest"),
        "chart-spent": v("chart-spent"),
        "chart-invest": v("chart-invest"),
        "chart-left": v("chart-left"),
        income: v("income"),
        "income-bg": v("income-bg"),
        expense: v("expense"),
        "expense-bg": v("expense-bg"),
        invest: v("invest"),
        "invest-bg": v("invest-bg"),
        warning: v("warning"),
        "warning-bg": v("warning-bg"),
        danger: v("danger"),
        "danger-bg": v("danger-bg"),
      },
      fontFamily: {
        sans: ["Manrope", "system-ui", "sans-serif"],
        display: ["Fraunces", "Georgia", "serif"],
      },
      borderRadius: {
        card: "20px",
      },
      boxShadow: {
        card: v("shadow-card"),
        sheet: v("shadow-sheet"),
        dialog: v("shadow-dialog"),
      },
    },
  },
  plugins: [],
};
