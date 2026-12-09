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
