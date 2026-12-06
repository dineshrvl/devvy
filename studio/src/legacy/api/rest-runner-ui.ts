/** Small re-export so the runner screen has one import line for its UI pieces. */
export { Badge, Button, Empty, Field, Icon, IconButton, Note, Select, Switch, TextInput, cn, downloadText } from '@/kit';
export const fmtMsSafe = (ms: number) => (!ms ? '' : ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`);
