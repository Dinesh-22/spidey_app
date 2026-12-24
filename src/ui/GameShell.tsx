'use client';
import Loading from './Loading';
import dynamic from 'next/dynamic';
const GameApp = dynamic(() => import('./GameApp'), { ssr: false, loading: () => <Loading /> });
export default function GameShell() { return <GameApp />; }
