import next from 'eslint-config-next';
import ts from 'eslint-config-next/typescript';

const config = [...next, ...ts, { ignores: ['.next/', 'data/', 'public/world/', 'tools/world-build/', 'next-env.d.ts'] }];
export default config;
