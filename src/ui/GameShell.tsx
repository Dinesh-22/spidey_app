'use client';
import dynamic from 'next/dynamic';
const GameApp = dynamic(() => import('./GameApp'), { ssr: false, loading: () => <p style={{ padding: 40 }}>Loading Spidey Skyrigger…</p> });
export default function GameShell() { return <GameApp />; }
