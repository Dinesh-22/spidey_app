import next from 'eslint-config-next';
import ts from 'eslint-config-next/typescript';

const config = [...next, ...ts, { ignores: ['.next/', 'data/', 'public/', 'tools/world-build/', '.vercel/', 'next-env.d.ts'] }];
export default config;
