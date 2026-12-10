import type { Config } from "tailwindcss";

// Design tokens for Liner. Change the palette here and the whole site follows.
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        paper: "#F5F6F8", // page background
        surface: "#FFFFFF", // panels
        ink: "#1B1C20", // main text
        muted: "#62656E", // secondary text
        faint: "#8B8E97", // tertiary text, disabled
        line: "#E2E4E9", // hairlines
        wash: "#EDEEF2", // subtle fills, skeletons
        cobalt: { DEFAULT: "#3342F0", dark: "#2430C4", soft: "#E8EAFE" },
        lemon: { DEFAULT: "#F3EC5A", soft: "#FBF8C4" },
        rose: { DEFAULT: "#D1345B" },
      },
      fontFamily: {
        display: ['"Bricolage Grotesque Variable"', "ui-sans-serif", "system-ui", "sans-serif"],
        sans: ['"Instrument Sans Variable"', "ui-sans-serif", "system-ui", "sans-serif"],
      },
      borderRadius: { DEFAULT: "6px" },
    },
  },
  plugins: [],
};

export default config;
