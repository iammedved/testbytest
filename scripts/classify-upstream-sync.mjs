const high = [/^\.github\//, /(^|\/)(package(-lock)?\.json|pnpm-lock\.yaml|yarn\.lock|\.mcp\.json)$/i, /^(\.codex-plugin|\.agents|skills|src\/(hosts|claude)|scripts\/windows)\//, /^(scripts\/classify-upstream-sync|docs\/(UPSTREAM_SYNC|RELEASING))/i];
const medium = [/^(src|test|viewer)\//];
function safe(path) { return typeof path === 'string' && path && !/[\0-\x1f\x7f\\]/.test(path) && !path.startsWith('/') && !/^[A-Za-z]:/.test(path) && !path.includes('//') && !path.split('/').includes('..'); }
export function classifyNameStatus(input) {
  if (typeof input !== 'string') return { risk: 'high', paths: [] };
  if (input === '') return { risk: 'none', paths: [] };
  const fields=input.split('\0'); if (fields.at(-1)!=='') return { risk:'high',paths:[] }; const paths=[];
  for(let i=0;i<fields.length-1;) { const status=fields[i++]; if(!/^[ACDMRTU][0-9]*$/.test(status)) return {risk:'high',paths:[]}; const count=/^[RT]/.test(status)?2:1; for(let n=0;n<count;n++){const p=fields[i++];if(!safe(p))return {risk:'high',paths:[]};paths.push(p)} }
  const ordered=[...new Set(paths)].sort(); const risk=ordered.some(p=>high.some(r=>r.test(p)))?'high':ordered.some(p=>medium.some(r=>r.test(p)))?'medium':ordered.every(p=>/^docs\//.test(p)||/^(README|LICENSE)/i.test(p))?'low':'high'; return {risk,paths:ordered};
}
if (process.argv[1] === new URL(import.meta.url).pathname) process.stdin.on('data', d => process.stdout.write(JSON.stringify(classifyNameStatus(d.toString()))));
