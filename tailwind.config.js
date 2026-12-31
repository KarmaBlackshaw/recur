/** @type {import('tailwindcss').Config} */
module.exports = {
  content: [
    "./app/**/*.{js,jsx,ts,tsx}",
    "./components/**/*.{js,jsx,ts,tsx}",
    "./context/**/*.{js,jsx,ts,tsx}",
  ],
  presets: [require("nativewind/preset")],
  // The app is dark-only (no `dark:` classes). NativeWind's web runtime throws on the default "media".
  darkMode: "class",
  theme: {
    extend: {
      colors: {
        background: "#161618",
        surface: "#1C1C1E",
        primary: "#6366F1",
        secondary: "#818CF8",
        paid: "#34D399",
        overdue: "#F87171",
        border: "rgba(255,255,255,0.07)",
        textPrimary: "#FFFFFF",
        textMuted: "rgba(255,255,255,0.5)",
        textSecondary: "rgba(255,255,255,0.65)",
      },
      fontFamily: {
        oswald: ["Oswald_Regular"],
        "oswald-medium": ["Oswald_Medium"],
        "oswald-semibold": ["Oswald_SemiBold"],
        "oswald-bold": ["Oswald_Bold"],
        quicksand: ["Quicksand_400Regular"],
        "quicksand-medium": ["Quicksand_500Medium"],
        "quicksand-semibold": ["Quicksand_600SemiBold"],
        "quicksand-bold": ["Quicksand_700Bold"],
      },
    },
  },
  plugins: [],
};
