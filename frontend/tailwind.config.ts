import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class"],
  content: [
    "./src/pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      colors: {
        ink: {
          DEFAULT: "#190019",
          50: "#361236",
          100: "#2B124C",
          800: "#140014",
          900: "#0D000D",
        },
        indigo: {
          DEFAULT: "#2B124C",
          surface: "#240E40",
          card: "#34175B",
        },
        plum: {
          DEFAULT: "#522B5B",
          surface: "#44234C",
          hover: "#62356D",
        },
        mauve: {
          DEFAULT: "#854F6C",
          light: "#A46687",
        },
        rose: {
          DEFAULT: "#DFB6B2",
          tint: "#EED5D2",
        },
        cream: {
          DEFAULT: "#FBE4D8",
          light: "#FDF5F0",
          page: "#FAF6F2",
        },
        // Semantic colours matching mood
        success: {
          DEFAULT: "#2D6A4F",
          light: "#E8F5E9",
          dark: "#52B788",
        },
        warning: {
          DEFAULT: "#B45309",
          light: "#FEF3C7",
          dark: "#F59E0B",
        },
        danger: {
          DEFAULT: "#991B1B",
          light: "#FEE2E2",
          dark: "#EF4444",
        },
        info: {
          DEFAULT: "#1E40AF",
          light: "#DBEAFE",
          dark: "#60A5FA",
        },
      },
      borderRadius: {
        "24": "24px",
      },
      fontFamily: {
        sans: ["'Inter Tight Variable'", "Inter Tight", "sans-serif"],
      },
      boxShadow: {
        soft: "0 4px 20px -2px rgba(25, 0, 25, 0.05), 0 2px 6px -1px rgba(25, 0, 25, 0.03)",
        card: "0 10px 30px -4px rgba(43, 18, 76, 0.06), 0 4px 12px -2px rgba(43, 18, 76, 0.03)",
        glow: "0 0 35px rgba(223, 182, 178, 0.35)",
        orb: "0 12px 40px rgba(82, 43, 91, 0.45), inset 0 2px 14px rgba(251, 228, 216, 0.6)",
      },
    },
  },
  plugins: [],
};

export default config;
