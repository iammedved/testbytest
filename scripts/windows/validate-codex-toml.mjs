import { parse } from 'smol-toml';

const MAX_BYTES = 1024 * 1024;
let text = '';
let bytes = 0;
process.stdin.setEncoding('utf8');

try {
  for await (const chunk of process.stdin) {
    bytes += Buffer.byteLength(chunk, 'utf8');
    if (bytes > MAX_BYTES) throw new Error('bounded rejection');
    text += chunk;
  }
  parse(text);
  process.stdout.write('OK\n');
} catch {
  process.stderr.write('Invalid TOML configuration\n');
  process.exitCode = 2;
}
