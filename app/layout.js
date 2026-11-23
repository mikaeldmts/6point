export const metadata = {
  title: "6Point",
  description: "Meu projeto Next.js"
};

export default function RootLayout({ children }) {
  return (
    <html lang="pt-BR">
      <body>{children}</body>
    </html>
  );
}
