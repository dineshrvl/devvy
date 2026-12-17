---
lang: shell
docs: OpenSSH manual pages | https://www.openssh.com/manual.html
docs: ssh_config | https://man.openbsd.org/ssh_config
---
OpenSSH 9.x. Commands are for copying. The Key Generators tool can make SSH keys on this device.

## Keys

### Create a key
Ed25519 is the modern default: short and fast.
```
ssh-keygen -t ed25519 -C "ada@laptop"
ssh-keygen -t ed25519 -f ~/.ssh/id_work -C "ada@work"
ssh-keygen -t rsa -b 4096          # only for old servers
ssh-keygen -p -f ~/.ssh/id_ed25519 # change the passphrase
```

### Install a key on a server
```
ssh-copy-id -i ~/.ssh/id_ed25519.pub ada@server.example.com
cat ~/.ssh/id_ed25519.pub | ssh ada@server 'mkdir -p ~/.ssh && chmod 700 ~/.ssh && cat >> ~/.ssh/authorized_keys && chmod 600 ~/.ssh/authorized_keys'
```

### ssh-agent
```
eval "$(ssh-agent -s)"
ssh-add ~/.ssh/id_ed25519
ssh-add -l                          # loaded keys
ssh-add --apple-use-keychain ~/.ssh/id_ed25519   # macOS: remember the passphrase
```

### Fingerprints and known hosts
```
ssh-keygen -lf ~/.ssh/id_ed25519.pub        # fingerprint of a key
ssh-keyscan -t ed25519 server.example.com   # a server's host key
ssh-keygen -R server.example.com            # forget a changed host key
```

## Connect

### Log in and run commands
```
ssh ada@server.example.com
ssh -p 2222 ada@server.example.com
ssh -i ~/.ssh/id_work ada@server
ssh ada@server 'uptime && df -h /'          # run and return
ssh -t ada@server 'sudo journalctl -f'      # needs a terminal
ssh -v ada@server                           # debug connection problems
```

### ~/.ssh/config
```
Host *
  AddKeysToAgent yes
  ServerAliveInterval 30
  IdentitiesOnly yes

Host prod
  HostName 203.0.113.10
  User deploy
  Port 2222
  IdentityFile ~/.ssh/id_work

Host internal-*
  ProxyJump bastion
  User ada

Host bastion
  HostName bastion.example.com
```

### Jump hosts
```
ssh -J bastion.example.com ada@10.0.1.5
ssh -J user@bastion:2222,user@hop2 target
```

### Keep connections open and reuse them
```
Host *
  ControlMaster auto
  ControlPath ~/.ssh/cm-%r@%h:%p
  ControlPersist 10m
```

## Tunnels

### Local forward: reach a remote service on localhost
```
ssh -L 5432:localhost:5432 prod          # remote Postgres at localhost:5432
ssh -L 8080:internal-app:80 bastion      # a host only the bastion can reach
ssh -N -f -L 6379:localhost:6379 prod    # no shell, in the background
```

### Remote forward: expose a local port on the server
```
ssh -R 9000:localhost:3000 server        # server:9000 -> your localhost:3000
```

### SOCKS proxy
```
ssh -D 1080 -N bastion                   # then use SOCKS5 localhost:1080
curl --socks5-hostname localhost:1080 http://internal-app/
```

## Copy files

### scp
```
scp file.txt ada@server:/tmp/
scp -r ada@server:/var/log/app ./logs
scp -P 2222 -J bastion file.txt ada@10.0.1.5:~
```

### rsync over SSH
Trailing slash on the source copies its contents, not the folder.
```
rsync -avz --progress src/ ada@server:/srv/app/
rsync -avz --delete --exclude node_modules ./ server:/srv/app/   # mirror (deletes extra files)
rsync -avzn src/ server:/srv/app/       # dry run
rsync -avz -e "ssh -p 2222" src/ server:/srv/app/
```

### sftp and sshfs
```
sftp ada@server            # get, put, ls, cd, lcd
sshfs ada@server:/srv ~/mnt/srv && umount ~/mnt/srv
```

## Server side

### Harden sshd_config
```
# /etc/ssh/sshd_config.d/hardening.conf
PasswordAuthentication no
PermitRootLogin no
KbdInteractiveAuthentication no
AllowUsers ada deploy
MaxAuthTries 3
```

### Apply and check
```
sudo sshd -t                          # test the config
sudo systemctl reload ssh             # sshd on some systems
sudo journalctl -u ssh -f
```

### Signing Git commits with SSH
```
git config --global gpg.format ssh
git config --global user.signingkey ~/.ssh/id_ed25519.pub
git config --global commit.gpgsign true
```

## Config in depth

### A fuller ~/.ssh/config
The first value found for each option wins, so put specific hosts above Host *.
```
Include ~/.ssh/config.d/*

Host bastion-us
  HostName bastion.us.example.com
  User ada
  IdentityFile ~/.ssh/id_work
  ForwardAgent no

Host shop-* 10.20.*
  User deploy
  ProxyJump bastion-us
  IdentityFile ~/.ssh/id_work
  StrictHostKeyChecking accept-new     # trust new hosts, still refuse changed keys

Host github.com bitbucket.org
  User git
  IdentityFile ~/.ssh/id_ed25519

Host *
  ServerAliveInterval 30
  ServerAliveCountMax 4
  AddKeysToAgent yes
  UseKeychain yes                      # macOS only
  HashKnownHosts no
```

### See what config applies
```
ssh -G shop-api-1 | grep -E '^(hostname|user|port|identityfile|proxyjump) '
ssh -vvv shop-api-1 2>&1 | grep -E 'Reading configuration|Offering|Authenticated'
```

### Older servers and algorithms
Only enable legacy algorithms for the host that needs them.
```
Host old-router
  HostName 192.0.2.1
  HostKeyAlgorithms +ssh-rsa
  PubkeyAcceptedAlgorithms +ssh-rsa
  KexAlgorithms +diffie-hellman-group14-sha1
ssh -Q key; ssh -Q kex; ssh -Q cipher      # what this client supports
```

## Jump hosts and tunnels in depth

### ProxyJump vs ProxyCommand
```
ssh -J bastion target                                  # modern
ssh -o ProxyCommand="ssh -W %h:%p bastion" target      # old clients
scp -J bastion file.txt target:/tmp/
rsync -e "ssh -J bastion" -av src/ target:/srv/
```

### Tunnels in the config file
```
Host ch-tunnel
  HostName shop-db-1
  ProxyJump bastion-us
  LocalForward 8123 localhost:8123        # ClickHouse HTTP
  LocalForward 9092 kafka-1.internal:9092 # Kafka broker the db host can reach
  SessionType none                        # like -N (OpenSSH 8.7+)
  ExitOnForwardFailure yes
ssh -f ch-tunnel                          # open in the background
```

### Bind addresses and dynamic forwards
```
ssh -L 127.0.0.1:5432:db:5432 bastion      # only this machine can use the port
ssh -L 0.0.0.0:8080:app:80 bastion         # anyone on your LAN can use it
ssh -R 0.0.0.0:9000:localhost:3000 server  # needs GatewayPorts yes on the server
ssh -D 127.0.0.1:1080 -N -C bastion        # SOCKS proxy with compression
```

### Manage a background tunnel
```
ssh -fNM -S ~/.ssh/tun-%h bastion -L 8443:app:443   # master with a control socket
ssh -S ~/.ssh/tun-bastion -O check bastion
ssh -S ~/.ssh/tun-bastion -O exit bastion           # close it
autossh -M 0 -f -N -o ServerAliveInterval=30 ch-tunnel   # reconnect automatically
```

### Escape sequences in a session
Type at the start of a line, after Enter.
```
~.    disconnect a frozen session
~C    command line: add -L 8080:localhost:80 to a live session
~#    list forwarded connections
~?    help
```

## Agent and keys in depth

### Agent forwarding, carefully
With forwarding, root on the remote host can use your agent while you are connected. Prefer ProxyJump; forward only to hosts you trust.
```
ssh -A bastion                       # forward for one session
ssh-add -c ~/.ssh/id_work            # confirm each use (needs ssh-askpass)
ssh-add -t 4h ~/.ssh/id_work         # unload after 4 hours
ssh-add -D                           # remove all keys from the agent
```

### Hardware and FIDO keys
```
ssh-keygen -t ed25519-sk -O resident -O verify-required -C "ada@yubikey"
ssh-keygen -K                        # download resident keys from the token
```

### Restrict what a key can do (authorized_keys)
```
from="10.0.0.0/8",command="/usr/local/bin/backup.sh",no-port-forwarding,no-pty ssh-ed25519 AAAA... backup@ci
restrict,port-forwarding,permitopen="localhost:5432" ssh-ed25519 AAAA... tunnel-only
```

### Public key from a private key, and key formats
```
ssh-keygen -y -f ~/.ssh/id_ed25519 > id_ed25519.pub
ssh-keygen -l -E md5 -f key.pub          # old-style MD5 fingerprint
ssh-keygen -e -m PEM -f key.pub          # export public key as PEM
ssh-keygen -p -m PEM -f id_rsa           # rewrite an RSA private key in PEM (old tools)
chmod 600 ~/.ssh/id_*; chmod 644 ~/.ssh/*.pub; chmod 700 ~/.ssh
```

### SSH certificates
A CA signs user keys, so servers trust the CA instead of each key.
```
ssh-keygen -t ed25519 -f user_ca
ssh-keygen -s user_ca -I ada -n ada,deploy -V +8h ~/.ssh/id_ed25519.pub   # writes id_ed25519-cert.pub
ssh-keygen -L -f ~/.ssh/id_ed25519-cert.pub
# server: TrustedUserCAKeys /etc/ssh/user_ca.pub
```

## known_hosts

### Host key changed or unknown
A changed key can mean a rebuilt server or an attack: confirm the new fingerprint out of band before removing the old one.
```
ssh-keygen -F shop-api-1                          # is it in known_hosts?
ssh-keygen -R shop-api-1                          # remove the old entry
ssh-keygen -R "[shop-api-1]:2222"                 # non-standard port
ssh-keyscan -H shop-api-1 >> ~/.ssh/known_hosts   # add (only on a trusted network)
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub # on the server: its fingerprint
ssh -o UserKnownHostsFile=/dev/null -o StrictHostKeyChecking=no host   # throwaway VMs only
```

## Troubleshooting

### Permission denied (publickey)
```
ssh -v host 2>&1 | grep -E 'Offering|Server accepts|denied'   # which keys were tried
ssh -o IdentitiesOnly=yes -i ~/.ssh/id_work host               # try exactly one key
ls -ld ~ ~/.ssh ~/.ssh/authorized_keys                         # on the server: not group or world writable
sudo journalctl -u ssh -n 50                                   # server log: the real reason
sudo restorecon -Rv ~/.ssh                                     # SELinux labels (RHEL)
```
Too many keys in the agent can cause "Too many authentication failures": use IdentitiesOnly yes.

### Slow login or dropped sessions
```
ssh -o GSSAPIAuthentication=no host        # skip slow Kerberos attempts
# server: UseDNS no                          # skip reverse DNS
ssh -o ServerAliveInterval=15 host         # keep NAT and firewalls from dropping idle sessions
ssh -o ConnectTimeout=5 host
mosh host                                  # survives roaming and sleep
```
