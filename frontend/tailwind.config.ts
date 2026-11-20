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
        page: "var(--page-bg)",
        surface: {
          DEFAULT: "var(--surface-bg)",
          raised: "var(--surface-raised)",
        },
        ink: {
          DEFAULT: "var(--ink)",
          50: "var(--surface-raised)",
          100: "var(--text-muted)",
          800: "var(--ink)",
          900: "var(--ink)",
        },
        muted: {
          DEFAULT: "var(--text-muted)",
        },
        border: {
          DEFAULT: "var(--border-color)",
          card: "var(--border-card)",
          muted: "var(--border-muted)",
        },
        // Accents
        lime: {
          DEFAULT: "#D7F23C",
          highlight: "#D7F23C",
        },
        purple: {
          DEFAULT: "#7B5CFA",
          light: "#E4DDFF",
        },
        yellow: {
          DEFAULT: "#FFE9A8",
        },
        peach: {
          DEFAULT: "#FFD9C7",
        },
        teal: {
          DEFAULT: "#2DD4BF",
        },
        // Semantic
        success: {
          DEFAULT: "#16A34A",
          light: "var(--chip-success-bg)",
          dark: "#16A34A",
        },
        warning: {
          DEFAULT: "#F59E0B",
          light: "var(--chip-warning-bg)",
          dark: "#F59E0B",
        },
        danger: {
          DEFAULT: "#E5484D",
          light: "var(--chip-danger-bg)",
          dark: "#E5484D",
        },
        info: {
          DEFAULT: "#7B5CFA",
          light: "#E4DDFF",
          dark: "#7B5CFA",
        },
        // Legacy color mappings for full backward compatibility
        cream: {
          DEFAULT: "#FFE9A8",
          light: "#E4DDFF",
          page: "var(--page-bg)",
        },
        indigo: {
          DEFAULT: "#7B5CFA",
          surface: "var(--surface-bg)",
          card: "var(--surface-raised)",
        },
        plum: {
          DEFAULT: "#7B5CFA",
          surface: "var(--surface-raised)",
          hover: "#6A4BE8",
        },
        mauve: {
          DEFAULT: "var(--text-muted)",
          light: "var(--text-muted)",
        },
        rose: {
          DEFAULT: "#FFD9C7",
          tint: "#E4DDFF",
        },
      },
      borderRadius: {
        card: "20px",
        chip: "14px",
        pill: "999px",
        full: "999px",
        "24": "20px",
      },
      borderWidth: {
        DEFAULT: "1.5px",
        "1.5": "1.5px",
      },
      fontFamily: {
        heading: ["'Bricolage Grotesque Variable'", "'Bricolage Grotesque'", "sans-serif"],
        body: ["'DM Sans Variable'", "'DM Sans'", "sans-serif"],
        sans: ["'DM Sans Variable'", "'DM Sans'", "sans-serif"],
      },
      fontSize: {
        title: ["40px", { lineHeight: "1.15", fontWeight: "700" }],
        section: ["20px", { lineHeight: "1.3", fontWeight: "700" }],
        body: ["14px", { lineHeight: "1.5" }],
      },
      boxShadow: {
        none: "none",
        soft: "none",
        card: "none",
        floating: "0 14px 34px -4px rgba(17, 17, 17, 0.12), 0 4px 12px -2px rgba(17, 17, 17, 0.08)",
        dropdown: "0 8px 24px -2px rgba(17, 17, 17, 0.12)",
        modal: "0 24px 48px -6px rgba(17, 17, 17, 0.2)",
      },
    },
  },
  plugins: [],
};

export default config;
