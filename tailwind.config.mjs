/** @type {import('tailwindcss').Config} */
const config = {
  content: ["./src/**/*.{js,ts,jsx,tsx,mdx}"],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "-apple-system", "Segoe UI", "Roboto", "sans-serif"],
      },
      colors: {
        brand: {
          50: "#F0F6FC",
          100: "#DCEBFA",
          200: "#B9D7F5",
          600: "#1B5299",
          700: "#143F7A",
          800: "#0F2F5C",
          900: "#0A2142",
        },
      },
    },
  },
  plugins: [],
};

export default config;
