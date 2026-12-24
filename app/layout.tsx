import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import localFont from 'next/font/local';
import './globals.css';

const archivo = localFont({
  src: [
    { path: './fonts/archivo-normal.woff2', weight: '100 900', style: 'normal' },
    { path: './fonts/archivo-italic.woff2', weight: '100 900', style: 'italic' },
  ],
  variable: '--archivo',
});

export const metadata: Metadata = { title: 'Spidey Skyrigger', description: 'Swing, run and fight across a real street plan of New York.' };
export const viewport: Viewport = { themeColor: '#060e20', width: 'device-width', initialScale: 1 };
export default function RootLayout({ children }: { children: ReactNode }) { return <html lang="en" className={archivo.variable}><body>{children}</body></html>; }
