import type { Metadata } from 'next';
import { Inter, Space_Grotesk } from 'next/font/google';
import './globals.css';

const inter = Inter({
  subsets: ['latin'],
  variable: '--font-inter',
});

const spaceGrotesk = Space_Grotesk({
  subsets: ['latin'],
  variable: '--font-space-grotesk',
});

export const metadata: Metadata = {
  title: 'carbonseed | Automated CO2 Monitoring & Compliance for Indian Industry',
  description: 'Stack-level CO2 monitoring, Scope 1 + Scope 2 accounting, threshold alerts and one-click compliance reports (CPCB/SPCB, CCTS, BRSR Core, CBAM) for Indian industry.',
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <html lang="en" className={`${inter.variable} ${spaceGrotesk.variable}`}>
      <body className="bg-surface text-ink font-sans antialiased">
        {children}
      </body>
    </html>
  )
}
