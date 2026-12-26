import localFont from 'next/font/local'
// Self-hosted (was next/font/google). Google Fonts changed its file URLs on
// 2026-12-11 and Turbopack's google-font loader broke the production build.
import './globals.css'
import Header from '@/components/nav/Header'
import Footer from '@/components/nav/Footer'
import { Analytics } from '@vercel/analytics/next'

const geistSans = localFont({
  src: './fonts/geist.woff2',
  variable: '--font-geist-sans',
  weight: '100 900',
  display: 'swap',
})

const geistMono = localFont({
  src: './fonts/geist-mono.woff2',
  variable: '--font-geist-mono',
  weight: '100 900',
  display: 'swap',
})

const newsreader = localFont({
  src: './fonts/newsreader.woff2',
  variable: '--font-newsreader',
  weight: '400 500',
  display: 'swap',
})

const michroma = localFont({
  src: './fonts/michroma.woff2',
  variable: '--font-michroma',
  weight: '400',
  display: 'swap',
})

export const metadata = {
  metadataBase: new URL('https://agentcrush.xyz'),
  title: 'AgentCrush',
  description: 'AgentCrush is the background check for AI agents. Before your AI relies on another agent or tool, it asks AgentCrush: Can it do the job? Is it legit and still active? What is its track record?',
  icons: {
    icon: [
      { url: '/favicon.ico', sizes: 'any' },
      { url: '/icon.png', type: 'image/png', sizes: '512x512' },
    ],
    shortcut: '/favicon.ico',
    apple: { url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' },
  },
  manifest: '/site.webmanifest',
  openGraph: {
    title: 'AgentCrush',
    description: 'AgentCrush is the background check for AI agents. Before your AI relies on another agent or tool, it asks AgentCrush: Can it do the job? Is it legit and still active? What is its track record?',
    url: 'https://agentcrush.xyz',
    siteName: 'AgentCrush',
    images: [{ url: 'https://agentcrush.xyz/og-default.png', width: 1200, height: 630, alt: 'AgentCrush. The background check for AI agents.' }],
    type: 'website',
  },
  twitter: {
    card: 'summary_large_image',
    title: 'AgentCrush',
    description: 'AgentCrush is the background check for AI agents. Before your AI relies on another agent or tool, it asks AgentCrush: Can it do the job? Is it legit and still active? What is its track record?',
    images: ['https://agentcrush.xyz/og-default.png'],
  },
}

export default function RootLayout({ children }) {
  return (
    <html lang="en">
      <body className={`${geistSans.variable} ${geistMono.variable} ${michroma.variable} ${newsreader.variable} antialiased bg-[#0b0d14] text-white`}>
        <Header />
        {children}
        <Footer />
        <Analytics />
      </body>
    </html>
  )
}
