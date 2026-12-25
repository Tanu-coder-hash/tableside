import { mkdirSync, openSync, closeSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

const name = 'backups/tableside-' + new Date().toISOString().replace(/[:.]/g, '-') + '.dump';
mkdirSync('backups', { recursive: true });
const fd = openSync(name, 'wx', 0o600);
try {
  execFileSync(
    'docker',
    [
      'exec',
      'supabase_db_tableside',
      'pg_dump',
      '-U',
      'postgres',
      '-d',
      'postgres',
      '-n',
      'public',
      '-n',
      'tableside_private',
      '-Fc',
    ],
    { stdio: ['ignore', fd, 'inherit'] },
  );
} finally {
  closeSync(fd);
}
const input = openSync(name, 'r');
try {
  execFileSync('docker', ['exec', '-i', 'supabase_db_tableside', 'pg_restore', '--list'], {
    stdio: [input, 'ignore', 'inherit'],
  });
} finally {
  closeSync(input);
}
console.log('Checked local application database archive', name);
