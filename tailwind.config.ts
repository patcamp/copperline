import type { Config } from "tailwindcss";

/**
 * Copperline design tokens.
 * The look is deliberately QuickBooks-adjacent (deep green, white cards,
 * calm gray canvas) with one signature of our own: copper — the wire in
 * every electrician's van and the color of money owed.
 */
const config: Config = {
  content: ["./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: {
          DEFAULT: "#14231B", // deep green-black, primary text + sidebar
          soft: "#3D4A43",
          faint: "#6B776F",
        },
        canvas: "#F6F7F5",   // app background
        line: "#E3E7E1",     // borders / dividers
        green: {
          DEFAULT: "#177A3E", // primary actions (QuickBooks-adjacent, not cloned)
          deep: "#0F5C2E",
          tint: "#E8F3EC",
        },
        copper: {
          DEFAULT: "#B4651F", // the signature: overdue money is copper
          deep: "#8C4A12",
          tint: "#F8EDE2",
        },
        danger: { DEFAULT: "#B3261E", tint: "#FBEAE9" },
        warn: { DEFAULT: "#9A6700", tint: "#FFF4DC" },
      },
      fontFamily: {
        sans: ["var(--font-inter)", "system-ui", "sans-serif"],
        display: ["var(--font-sora)", "var(--font-inter)", "sans-serif"],
      },
      boxShadow: {
        card: "0 1px 2px rgba(20,35,27,0.06), 0 1px 3px rgba(20,35,27,0.04)",
        lift: "0 4px 16px rgba(20,35,27,0.10)",
      },
      borderRadius: { card: "10px" },
    },
  },
  plugins: [],
};
export default config;
