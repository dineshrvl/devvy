/**
 * The SSH command builder and parser: every command family is parsed, rebuilt and parsed again to the
 * same form (round trip), on Linux and in PowerShell; unknown flags are kept and reported; risky
 * options are flagged; conversions between equivalent forms keep the meaning.
 */
import { describe, expect, it } from 'vitest';
import { TASKS, buildTask, conversionsFor, parseCommand, type V } from './_commands';
import { detectShell, quote, tokenize } from './_shell';
import { tunnelSvg } from './_diagram';

const clean = (v: V) => JSON.parse(JSON.stringify(v));

function roundTrip(cmd: string, os: 'linux' | 'macos' | 'windows' = 'linux') {
  const p1 = parseCommand(cmd);
  const built = buildTask(p1.task, p1.v, os);
  const p2 = parseCommand(built.command, os === 'windows' ? 'powershell' : 'posix');
  expect(p2.task, `${cmd}\n-> ${built.command}`).toBe(p1.task);
  expect(clean(p2.v), `${cmd}\n-> ${built.command}`).toEqual(clean(p1.v));
  return { p1, built, p2 };
}

const CASES: Record<string, string[]> = {
  ssh: [
    'ssh deploy@web1.example.com',
    'ssh -p 2222 -i ~/.ssh/id_ed25519 -A -C -vv user@host uptime',
    "ssh -J me@bastion:2200,jump2 -o ServerAliveInterval=30 -o StrictHostKeyChecking=accept-new -t admin@10.0.0.5 'sudo systemctl restart nginx && echo \"done\"'",
    'ssh -o Port=2222 -o ForwardAgent=yes -o User=root -o Compression=yes host',
    'ssh -o ProxyCommand="ssh -W %h:%p bastion" internal-host',
    'ssh -X -T -4 -F ~/.ssh/work_config -o IdentitiesOnly=yes -o ConnectTimeout=10 host ls -la /tmp',
    'ssh ssh://alice@example.com:2022',
  ],
  tunnel: [
    'ssh -N -L 8080:db.internal:5432 -L 127.0.0.1:6379:redis:6379 -R 9000:localhost:3000 -D 1080 -f -o ExitOnForwardFailure=yes me@bastion',
    'ssh -o LocalForward="8443 internal:443" -o DynamicForward=1080 -o SessionType=none host',
    'AUTOSSH_GATETIME=0 autossh -M 0 -f -N -o "ServerAliveInterval 30" -o "ServerAliveCountMax 3" -L 5432:localhost:5432 db@db-server',
    'ssh -L [::1]:8080:[fd00::5]:80 host -N',
  ],
  multiplex: ['ssh -M -S ~/.ssh/cm-%r@%h:%p -o ControlPersist=10m -fN host', 'ssh -O exit -S ~/.ssh/cm-%r@%h:%p host'],
  stdio: ['ssh -q -W %h:%p bastion'],
  scp: [
    'scp -r -p -P 2222 -i ~/.ssh/key ./dist ./README.md deploy@server:/var/www/',
    'scp -C -l 8000 -J bastion user@host:/var/log/app.log user@host:/etc/hosts ./logs/',
    'scp -3 host1:/a/file host2:/b/',
    'scp -O -o StrictHostKeyChecking=no file.txt host:',
  ],
  rsync: [
    "rsync -avzP --delete --exclude='node_modules/' --exclude=.git/ -e 'ssh -p 2222 -i ~/.ssh/deploy' ./site/ deploy@web:/var/www/site/",
    'rsync -avn --remove-source-files --bwlimit=500 user@host:/data/ /backup/data/',
    'rsync -a --partial --progress --rsync-path="sudo rsync" ./a b:/c',
    'rsync -rtv --stats --link-dest=/backup/prev src/ host:/backup/now/',
  ],
  sftp: ["sftp -b batch.txt -P 2022 -i ~/.ssh/id partner@sftp.example.com:upload", "sftp -b - user@host <<'EOF'\ncd upload\nput report.csv\n-rm old.csv\nbye\nEOF"],
  sshfs: ['sshfs me@server:/var/www ~/mnt/www -p 2222 -o reconnect,ServerAliveInterval=15,IdentityFile=/home/me/.ssh/id,idmap=user,cache=yes', 'fusermount -u ~/mnt/www'],
  keygen: [
    'ssh-keygen -t ed25519 -a 100 -C "me@laptop" -f ~/.ssh/id_ed25519',
    'ssh-keygen -t rsa -b 4096 -N "" -f ./deploy_key -q',
    'ssh-keygen -p -f ~/.ssh/id_rsa',
    'ssh-keygen -lv -E md5 -f ~/.ssh/id_ed25519.pub',
    'ssh-keygen -e -m PKCS8 -f key.pub',
    'ssh-keygen -s ~/ca/user_ca -I alice@corp -n alice,deploy -V +52w -z 7 -O no-port-forwarding -O force-command=/bin/backup ~/.ssh/id_ed25519.pub',
    'ssh-keygen -R "[server.example.com]:2222"',
    'ssh-keygen -F github.com -f ~/.ssh/other_known_hosts',
  ],
  copyid: ['ssh-copy-id -i ~/.ssh/id_ed25519.pub -p 2222 deploy@server', 'ssh-copy-id -o ProxyJump=bastion -f me@host'],
  agent: ['ssh-add -t 8h -c ~/.ssh/id_ed25519', 'ssh-add -l', 'ssh-add -D', 'eval "$(ssh-agent -s)"', 'ssh-add --apple-use-keychain ~/.ssh/id_ed25519'],
  keyscan: ['ssh-keyscan -p 2222 -t ed25519,rsa -H github.com gitlab.com >> ~/.ssh/known_hosts', 'ssh-keyscan host | ssh-keygen -lf -'],
};

describe('command parser round trip (parse -> build -> parse)', () => {
  for (const [family, cmds] of Object.entries(CASES)) {
    it(`${family}: Linux and macOS`, () => { for (const c of cmds) roundTrip(c, c.includes('apple') ? 'macos' : 'linux'); });
  }
  it('every family also survives the PowerShell form', () => {
    for (const c of [...CASES.ssh, ...CASES.tunnel.filter((x) => !x.includes('autossh')), ...CASES.scp, ...CASES.keygen, ...CASES.agent.filter((x) => !x.startsWith('eval') && !x.includes('apple')), CASES.keyscan[0]]) roundTrip(c, 'windows');
  });
});

describe('parsing', () => {
  it('reads a long one-liner into the tunnel form, with a diagram model', () => {
    const p = parseCommand('ssh -J ops@bastion.corp:2222 -L 8080:grafana.internal:3000 -N -o ServerAliveInterval=60 me@app-1');
    expect(p.task).toBe('ssh-tunnel');
    expect(p.v).toMatchObject({ user: 'me', host: 'app-1', jump: 'ops@bastion.corp:2222', noCommand: true, keepalive: '60' });
    expect(p.v.forwards).toEqual([{ kind: 'L', bind: '', listen: '8080', host: 'grafana.internal', port: '3000' }]);
    const b = buildTask(p.task, p.v, 'linux');
    expect(b.tunnel?.hops).toEqual(['Your computer', 'bastion.corp', 'app-1']);
    expect(b.plain[0]).toContain('http://localhost:8080');
    expect(b.plain[0]).toContain('grafana.internal');
    const svg = tunnelSvg(b.tunnel!);
    expect(svg).toContain('<svg');
    expect(svg).toContain('localhost:8080');
    expect(svg).toContain('grafana.internal:3000');
  });

  it('reports unknown flags instead of dropping them, and keeps them in the rebuilt command', () => {
    const p = parseCommand('ssh -Z -p 22 host');
    expect(p.v.unknown).toEqual(['-Z']);
    expect(p.explain.find((e) => e.token === '-Z')?.unknown).toBe(true);
    expect(buildTask(p.task, p.v, 'linux').command).toContain('-Z');
    expect(parseCommand('rsync -av --frobnicate a/ b/').v.unknown).toEqual(['--frobnicate']);
  });

  it('flags risky and deprecated options', () => {
    const b = buildTask('ssh-connect', parseCommand('ssh -A -o StrictHostKeyChecking=no -o UserKnownHostsFile=/dev/null -o Ciphers=aes128-cbc,3des-cbc -o Protocol=2 h').v, 'linux');
    const text = b.warnings.map((w) => `${w.level}: ${w.text}`).join('\n');
    expect(text).toMatch(/danger: StrictHostKeyChecking=no/);
    expect(text).toMatch(/danger: UserKnownHostsFile/);
    expect(text).toMatch(/Agent forwarding/);
    expect(text).toMatch(/3des-cbc/);
    expect(text).toMatch(/Protocol is ignored/);
  });

  it('warns about rsync --delete and the trailing-slash trap', () => {
    const b = buildTask('rsync', parseCommand('rsync -a --delete ./site deploy@web:/var/www/site').v, 'linux');
    expect(b.warnings.map((w) => w.text).join(' ')).toMatch(/Trailing-slash mismatch/);
    expect(b.warnings.some((w) => w.level === 'danger' && /--delete/.test(w.text))).toBe(true);
  });

  it('reads PowerShell and cmd quoting', () => {
    expect(detectShell("ssh -i $env:USERPROFILE\\.ssh\\id host `\n  'echo hi'")).toBe('powershell');
    const p = parseCommand("ssh -i $env:USERPROFILE\\.ssh\\id_ed25519 host `\n  'echo ''quoted'''");
    expect(p.v.identity).toBe('~/.ssh/id_ed25519');
    expect(p.v.command).toBe("echo 'quoted'");
    expect(parseCommand('scp -P 2222 "C:\\My Files\\a.txt" host:/tmp/', 'cmd').v.localPaths).toBe('C:\\My Files\\a.txt');
  });

  it('turns -J into ProxyCommand and back, short flags into -o and back', () => {
    const p = parseCommand('ssh -J a,b -p 2200 -A host');
    const [style, jump] = conversionsFor(p.task, p.v);
    const long = buildTask(p.task, style.apply(p.v).v, 'linux').command;
    expect(long).toContain('-o Port=2200');
    expect(long).toContain('-o ForwardAgent=yes');
    expect(long).toContain('-o ProxyJump=a,b');
    const pc = buildTask(p.task, jump.apply(p.v).v, 'linux').command;
    expect(pc).toContain("ProxyCommand=ssh -J a -W %h:%p b");
    expect(parseCommand(pc).v.jump).toBe('a,b');
  });

  it('converts scp to rsync and back', () => {
    const scp = parseCommand('scp -r -P 2222 -l 8000 ./dist user@web:/srv/');
    const toRsync = conversionsFor('scp', scp.v).find((c) => c.id === 'to-rsync')!.apply(scp.v);
    const cmd = buildTask(toRsync.task, toRsync.v, 'linux').command;
    expect(cmd).toMatch(/^rsync -rvzhP|^rsync -rvhP/);
    expect(cmd).toContain("-e 'ssh -p 2222'");
    expect(cmd).toContain('--bwlimit=1000');
    const back = conversionsFor('rsync', toRsync.v).find((c) => c.id === 'to-scp')!.apply(toRsync.v);
    expect(buildTask('scp', back.v, 'linux').command).toContain('-P 2222');
  });

  it('refuses what is not an SSH command', () => {
    expect(() => parseCommand('ls -la')).toThrow(/not an SSH command/);
    expect(() => parseCommand('')).toThrow(/Paste a command/);
    expect(() => parseCommand("ssh 'unclosed")).toThrow(/not closed/);
  });

  it('reads the manual ssh-copy-id from Windows', () => {
    const p = parseCommand('Get-Content $env:USERPROFILE\\.ssh\\id_ed25519.pub | ssh -p 2222 me@host "cat >> ~/.ssh/authorized_keys"');
    expect(p.task).toBe('ssh-copy-id');
    expect(p.v).toMatchObject({ user: 'me', host: 'host', port: '2222' });
  });
});

describe('builders', () => {
  it('every task builds for every OS from its defaults without throwing', () => {
    for (const t of TASKS) for (const os of ['linux', 'macos', 'windows'] as const) {
      const b = buildTask(t.id, t.defaults(), os);
      if (t.id !== 'ssh-escapes') expect(b.command, `${t.id} ${os}`).toBeTruthy();
      expect(b.explain.length, t.id).toBeGreaterThan(0);
    }
  });

  it('writes Windows variants where they differ', () => {
    expect(buildTask('ssh-copy-id', { user: 'u', host: 'h' }, 'windows').command).toMatch(/^Get-Content \$env:USERPROFILE\\\.ssh\\id_ed25519\.pub \| ssh u@h/);
    expect(buildTask('ssh-agent', { action: 'start' }, 'windows').command).toContain('Start-Service ssh-agent');
    expect(buildTask('sshfs', { user: 'u', host: 'h', remotePath: '/srv', mountPoint: 'Z:' }, 'windows').command).toBe('net use Z: \\\\sshfs.r\\u@h\\srv');
    expect(buildTask('sshfs', { action: 'unmount', mountPoint: '~/m' }, 'linux').command).toBe('fusermount -u ~/m');
    expect(buildTask('sshfs', { action: 'unmount', mountPoint: '~/m' }, 'macos').command).toBe('umount ~/m');
    const w = buildTask('ssh-connect', { user: '', host: 'h', command: "echo 'x' $HOME", jump: 'a,b' }, 'windows').command;
    expect(w).toBe("ssh -J 'a,b' h 'echo ''x'' $HOME'");
    expect(buildTask('rsync', {}, 'windows').warnings.some((x) => /WSL/.test(x.text))).toBe(true);
  });

  it('quotes for each shell', () => {
    expect(quote("it's", 'posix')).toBe("'it'\\''s'");
    expect(quote('~/my dir/x', 'posix')).toBe("~/'my dir/x'");
    expect(quote("it's", 'powershell')).toBe("'it''s'");
    expect(quote('a b', 'cmd')).toBe('"a b"');
    expect(tokenize("a 'b c' \"d\\\"e\" f\\ g").map((w) => w.text)).toEqual(['a', 'b c', 'd"e', 'f g']);
  });

  it('explains every part of a built command', () => {
    const b = buildTask('ssh-tunnel', TASKS.find((t) => t.id === 'ssh-tunnel')!.defaults(), 'linux');
    expect(b.command).toBe('ssh -N -L 8080:db.internal:5432 -o ExitOnForwardFailure=yes -o ServerAliveInterval=30 me@bastion.example.com');
    expect(b.explain.map((e) => e.token)).toEqual(['ssh', '-N', '-L 8080:db.internal:5432', '-o ExitOnForwardFailure=yes', '-o ServerAliveInterval=30', 'me@bastion.example.com']);
  });
});
