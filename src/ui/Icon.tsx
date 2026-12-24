import { ICON, type MarkKind } from './navigation';
export const Icon = ({ kind, size = 18 }: { kind: MarkKind; size?: number }) => <svg className="ico" viewBox="-1 -1 26 26" width={size} height={size} aria-hidden="true"><path d={ICON[kind].path} fill={ICON[kind].color} fillRule="evenodd" /></svg>;
