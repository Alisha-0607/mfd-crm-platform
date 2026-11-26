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
        page: "var(--bg)",
        bg: "var(--bg)",
        paper: "var(--paper)",
        surface: {
          DEFAULT: "var(--paper)",
          2: "var(--sand)",
          raised: "var(--sand)",
        },
        sand: {
          DEFAULT: "var(--sand)",
        },
        ink: {
          DEFAULT: "var(--ink)",
          50: "var(--sand)",
          100: "var(--muted)",
          800: "var(--ink)",
          900: "var(--ink)",
        },
        muted: {
          DEFAULT: "var(--muted)",
        },
        line: "var(--line)",
        border: {
          DEFAULT: "var(--line)",
          card: "var(--line)",
          muted: "var(--border-muted)",
          hairline: "var(--line)",
        },

        // Primary: poppy (#D7261E, hover #B01E17; ONLY primary button colour, text #FFF8E8)
        primary: {
          DEFAULT: "var(--poppy)",
          hover: "var(--poppy-hover)",
          text: "#FFF8E8",
          deep: "var(--poppy-hover)",
          soft: "var(--accent-soft)",
        },
        poppy: {
          DEFAULT: "#D7261E",
          hover: "#B01E17",
          text: "#FFF8E8",
        },

        // Hues
        tangerine: {
          DEFAULT: "#F28C28",
          ink: "#1E1512",
        },
        gold: {
          DEFAULT: "#E8B923",
          ink: "#1E1512",
        },
        cerulean: {
          DEFAULT: "#A5BCD6",
          deep: "#5F86B5",
          pale: "#E1EAF4",
          soft: "var(--cerulean-pale)",
        },
        teal: {
          DEFAULT: "#1F7A87",
          text: "#FFF8E8",
        },
        sage: {
          DEFAULT: "#8FA05A",
          pale: "#E3E9C9",
        },
        pink: {
          DEFAULT: "#F29CC0",
          pale: "#FBDDEA",
        },
        peach: {
          DEFAULT: "#F8D9BC",
        },
        yellow: {
          DEFAULT: "#F5EFC6",
          soft: "#F5EFC6",
        },
        wine: {
          DEFAULT: "#5C1118",
          text: "#FFF8E8",
        },
        night: {
          DEFAULT: "#0F1A30",
          2: "#16264A",
          text: "#FFF8E8",
        },

        // Accent
        accent: {
          DEFAULT: "var(--accent)",
          soft: "var(--accent-soft)",
          ink: "var(--accent-ink)",
        },

        // Semantic aliases
        danger: {
          DEFAULT: "#5C1118",
          fill: "#5C1118",
          light: "rgba(92, 17, 24, 0.15)",
          text: "#5C1118",
        },
        success: {
          DEFAULT: "#8FA05A",
          fill: "#8FA05A",
          light: "#E3E9C9",
          text: "#1E1512",
        },
        warning: {
          DEFAULT: "#E8B923",
          light: "#F5EFC6",
          text: "#1E1512",
        },
        info: {
          DEFAULT: "#A5BCD6",
          light: "#E1EAF4",
          text: "#1E1512",
        },

        // Compatibility aliases for clean transition
        cream: {
          DEFAULT: "#F5EFC6",
          page: "var(--bg)",
          soft: "var(--sand)",
        },
        sceptre: {
          DEFAULT: "var(--accent)",
          glow: "var(--accent-soft)",
        },
        potting: "var(--ink)",
        java: "var(--ink)",
      },
      borderRadius: {
        card: "24px",
        panel: "32px",
        chip: "999px",
        pill: "999px",
        full: "999px",
        input: "14px",
        "14": "14px",
        "20": "24px",
        "24": "24px",
        "32": "32px",
      },
      borderWidth: {
        DEFAULT: "1px",
        "1": "1px",
        "1.5": "1.5px",
      },
      fontFamily: {
        display: ["'Anton'", "sans-serif"],
        heading: ["'Anton'", "sans-serif"],
        script: ["'Pinyon Script'", "cursive"],
        body: ["'Archivo Variable'", "'Archivo'", "sans-serif"],
        sans: ["'Archivo Variable'", "'Archivo'", "sans-serif"],
        mono: ["'Space Mono'", "monospace"],
      },
      fontSize: {
        hero: ["clamp(40px, 6vw, 72px)", { lineHeight: "0.95", fontWeight: "400" }],
        title: ["28px", { lineHeight: "0.95", fontWeight: "400" }],
        section: ["20px", { lineHeight: "1.1", fontWeight: "400" }],
        body: ["14px", { lineHeight: "1.5" }],
        label: ["13px", { lineHeight: "1.4", fontWeight: "600", letterSpacing: "0.1em" }],
      },
      boxShadow: {
        none: "none",
        soft: "var(--shadow-card)",
        card: "var(--shadow-card)",
        panel: "var(--shadow-panel)",
        dropdown: "var(--shadow-dropdown)",
        modal: "var(--shadow-modal)",
        floating: "var(--shadow-card)",
      },
      transitionDuration: {
        "150": "150ms",
        "300": "300ms",
      },
    },
  },
  plugins: [],
};

export default config;
