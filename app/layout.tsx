import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import './globals.css';

export const metadata: Metadata = { title: 'Spidey Skyrigger', description: 'Swing, run and fight across a real street plan of New York.' };
export const viewport: Viewport = { themeColor: '#0b1018', width: 'device-width', initialScale: 1 };
export default function RootLayout({ children }: { children: ReactNode }) { return <html lang="en"><body>{children}</body></html>; }
