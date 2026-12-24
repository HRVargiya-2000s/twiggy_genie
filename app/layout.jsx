import "@fontsource-variable/dm-sans";
import "@fontsource/instrument-serif/latin-400-italic.css";
import "./globals.css";
export const metadata = {
  title: "Twiggy Genie · Food assistant",
  description: "Find a meal, review your cart and follow a simulated delivery.",
  icons: { icon: "/icon.svg" },
};
export default function Layout({ children }) {
  return (
    <html lang="en-IN">
      <body>{children}</body>
    </html>
  );
}
