---
lang: shell
docs: Ansible documentation | https://docs.ansible.com/ansible/latest/
docs: Playbook keywords | https://docs.ansible.com/ansible/latest/reference_appendices/playbooks_keywords.html
docs: ansible.builtin modules | https://docs.ansible.com/ansible/latest/collections/ansible/builtin/index.html
docs: Ansible Vault | https://docs.ansible.com/ansible/latest/vault_guide/index.html
---
Ansible (ansible-core 2.18+, or the ansible community package 11+) configures machines over SSH with no agent. Inventory says which hosts, playbooks say what state they should be in, and modules are idempotent (running twice changes nothing the second time). YAML examples are checked with Parse. Always quote values that start with {{.

## Setup and inventory

### Install and check
```
pipx install --include-deps ansible          # or: uv tool install ansible-core
ansible --version
ansible-galaxy collection install community.general ansible.posix
ansible-config dump --only-changed           # settings that differ from defaults
ansible-doc ansible.builtin.copy             # module documentation
ansible-doc -l | grep -i docker
```

### ansible.cfg
Ansible reads ./ansible.cfg in the current folder first, then ~/.ansible.cfg.
```ini
[defaults]
inventory = inventories/prod/hosts.yml
remote_user = ops
host_key_checking = True
forks = 20
stdout_callback = ansible.builtin.default
callback_result_format = yaml
retry_files_enabled = False

[ssh_connection]
pipelining = True
```

### Inventory in INI
```ini
[web]
web01.example.com
web02.example.com ansible_port=2222

[db]
db01.example.com ansible_host=10.0.2.11

[edge]
edge[01:20].example.com

[prod:children]
web
db

[prod:vars]
ansible_user=ops
```

### Inventory in YAML
```yaml run=yaml
all:
  vars:
    ansible_user: ops
  children:
    web:
      hosts:
        web01.example.com:
        web02.example.com:
          ansible_port: 2222
    db:
      hosts:
        db01.example.com:
          ansible_host: 10.0.2.11
          postgres_version: 17
```

### Look at the inventory
```
ansible-inventory -i hosts.yml --graph
ansible-inventory -i hosts.yml --host web01.example.com      # variables of one host
ansible-inventory -i hosts.yml --list
ansible all -i hosts.yml --list-hosts
ansible 'web:&prod:!web02*' --list-hosts                      # web AND prod, NOT web02
```

## Ad-hoc commands

### Run one module on many hosts
-b becomes root (sudo); -K asks for the sudo password. shell and command run whatever you type, so double-check before running on all.
```
ansible all -m ansible.builtin.ping
ansible web -m ansible.builtin.command -a "uptime"
ansible web -m ansible.builtin.shell -a "df -h / | tail -1"
ansible db -b -m ansible.builtin.service -a "name=postgresql state=restarted"
ansible all -b -m ansible.builtin.apt -a "name=htop state=present update_cache=true"
ansible web -m ansible.builtin.copy -a "src=app.conf dest=/etc/app/app.conf mode=0644" -b
ansible all -m ansible.builtin.setup -a "filter=ansible_distribution*"   # facts
ansible edge -f 50 -m ansible.builtin.command -a "systemctl is-active myapp"
```

## Playbooks

### A first playbook
```yaml run=yaml
- name: Web servers
  hosts: web
  become: true
  vars:
    app_port: 8080
  tasks:
    - name: Install nginx
      ansible.builtin.package:
        name: nginx
        state: present

    - name: Write the site config
      ansible.builtin.template:
        src: templates/site.conf.j2
        dest: /etc/nginx/conf.d/site.conf
        mode: "0644"
      notify: Reload nginx

    - name: Start and enable nginx
      ansible.builtin.service:
        name: nginx
        state: started
        enabled: true

  handlers:
    - name: Reload nginx
      ansible.builtin.service:
        name: nginx
        state: reloaded
```

### Run a playbook
--check --diff is a dry run that shows what would change; use it before changing production.
```
ansible-playbook site.yml
ansible-playbook site.yml --check --diff
ansible-playbook site.yml -l web01.example.com          # limit to some hosts
ansible-playbook site.yml --tags nginx                  # only tagged tasks (--skip-tags too)
ansible-playbook site.yml --start-at-task "Write the site config"
ansible-playbook site.yml -e "app_port=9090 release=1.4.0"
ansible-playbook site.yml --syntax-check
ansible-playbook site.yml --list-tasks
ansible-playbook site.yml -vvv                          # connection debugging
ansible-playbook site.yml -K                            # ask for the sudo password
```

### Modules you use every day
```yaml run=yaml
- ansible.builtin.copy:
    content: "{{ app_config | to_nice_json }}"
    dest: /etc/app/config.json
    owner: app
    mode: "0640"
    backup: true
- ansible.builtin.lineinfile:
    path: /etc/ssh/sshd_config
    regexp: "^#?PasswordAuthentication"
    line: "PasswordAuthentication no"
  notify: Restart sshd
- ansible.builtin.file:
    path: /opt/app/logs
    state: directory
    owner: app
    mode: "0755"
- ansible.builtin.user:
    name: app
    system: true
    shell: /usr/sbin/nologin
- ansible.builtin.get_url:
    url: https://example.com/app-1.4.0.tar.gz
    dest: /tmp/app.tar.gz
    checksum: "sha256:0123abcd"
- ansible.builtin.unarchive:
    src: /tmp/app.tar.gz
    dest: /opt/app
    remote_src: true
- ansible.builtin.systemd_service:
    name: app
    state: restarted
    daemon_reload: true
```

### Loops, conditions and registered results
```yaml run=yaml
- name: Install packages
  ansible.builtin.package:
    name: "{{ item }}"
    state: present
  loop:
    - curl
    - jq
    - chrony

- name: Only on Debian family
  ansible.builtin.apt:
    name: unattended-upgrades
  when: ansible_facts['os_family'] == "Debian"

- name: Check the app version
  ansible.builtin.command: /opt/app/bin/app --version
  register: app_version
  changed_when: false

- name: Show it
  ansible.builtin.debug:
    msg: "Version {{ app_version.stdout }} on {{ inventory_hostname }}"

- name: Create users from a list of dictionaries
  ansible.builtin.user:
    name: "{{ item.name }}"
    groups: "{{ item.groups }}"
  loop: "{{ users }}"
  loop_control:
    label: "{{ item.name }}"
```

### Errors, blocks and rolling updates
```yaml run=yaml
- hosts: web
  serial: 2
  max_fail_percentage: 25
  tasks:
    - block:
        - name: Deploy
          ansible.builtin.command: /opt/app/deploy.sh
        - name: Wait for health
          ansible.builtin.uri:
            url: "http://localhost:8080/actuator/health"
            status_code: 200
          register: health
          retries: 10
          delay: 6
          until: health.status == 200
      rescue:
        - name: Roll back
          ansible.builtin.command: /opt/app/rollback.sh
      always:
        - name: Tell the team
          ansible.builtin.debug:
            msg: "Deploy finished on {{ inventory_hostname }}"
    - name: Tolerate a failing optional step
      ansible.builtin.command: /opt/app/optional.sh
      ignore_errors: true
```

## Variables and templates

### Where variables come from (simplified, later wins)
```
role defaults/main.yml               lowest: meant to be overridden
inventory group_vars/all, group_vars/<group>, host_vars/<host>
playbook vars:, vars_files:
role vars/main.yml
set_fact and register
extra vars (-e)                      highest: always win
```

### Project layout
```
inventories/
  prod/hosts.yml
  prod/group_vars/all.yml
  prod/group_vars/web.yml
  prod/host_vars/web01.example.com.yml
roles/
site.yml
requirements.yml
ansible.cfg
```

### Jinja2 templates and filters
Templates are .j2 files rendered on the controller with the host's variables.
```jinja
server {
    listen {{ app_port }};
    server_name {{ inventory_hostname }};
{% for backend in groups['app'] %}
    # {{ hostvars[backend]['ansible_host'] | default(backend) }}
{% endfor %}
}
{{ my_list | join(', ') }}
{{ name | default('unknown') | upper }}
{{ path | basename }}  {{ size_mb | int * 1024 }}  {{ data | to_nice_yaml }}
{{ users | selectattr('admin') | map(attribute='name') | list }}
{{ password | password_hash('sha512') }}
```

## Roles and collections

### Make and use a role
```
ansible-galaxy role init roles/nginx      # tasks/ handlers/ templates/ defaults/ vars/ meta/
ansible-galaxy install -r requirements.yml
ansible-galaxy collection install -r requirements.yml
```

### Use roles in a playbook
```yaml run=yaml
- hosts: web
  become: true
  roles:
    - common
    - role: nginx
      vars:
        nginx_port: 443
  tasks:
    - name: Include a role in the middle of tasks
      ansible.builtin.include_role:
        name: app
      when: deploy_app | default(true)
```

### requirements.yml
```yaml run=yaml
collections:
  - name: community.general
    version: ">=10.0.0"
  - name: community.docker
roles:
  - name: geerlingguy.docker
    version: 7.4.1
```

## Vault and secrets

### Encrypt files and strings
Keep the vault password out of the repository (a password manager, or a file outside the repo).
```
ansible-vault create group_vars/prod/vault.yml
ansible-vault edit group_vars/prod/vault.yml
ansible-vault view group_vars/prod/vault.yml
ansible-vault encrypt secrets.yml          # encrypts the file in place
ansible-vault decrypt secrets.yml          # writes the plain text back to disk
ansible-vault rekey secrets.yml            # change the password
ansible-vault encrypt_string 'S3cr3t!' --name 'db_password'
```

### Run with vault
```
ansible-playbook site.yml --ask-vault-pass
ansible-playbook site.yml --vault-password-file ~/.ansible/vault-pass.txt
ansible-playbook site.yml --vault-id prod@prompt --vault-id dev@~/.ansible/dev-pass
```

### Pattern: vault_ variables
Put secrets in vault.yml as vault_db_password and reference them from plain vars.yml, so you can grep for every variable.
```yaml run=yaml
db_user: app
db_password: "{{ vault_db_password }}"
api_token: "{{ vault_api_token }}"
```

## Debugging and quality

### Debug a run
```
ansible-playbook site.yml -vvv
ansible-playbook site.yml --step                 # confirm each task
ANSIBLE_KEEP_REMOTE_FILES=1 ansible-playbook site.yml
ansible -m ansible.builtin.debug -a "var=hostvars[inventory_hostname]" web01.example.com
ansible-lint site.yml
molecule test                                    # test a role in containers
```

### Common errors
```
"UNREACHABLE! ... Permission denied (publickey)"   wrong user or key: -u ops --private-key ~/.ssh/id_ed25519
"Missing sudo password"                            add -K, or passwordless sudo for the user
"found unacceptable key (unhashable type)"         a value starting with {{ is not quoted
"The conditional check ... failed"                 when: uses a variable that is undefined: | default()
"module not found"                                 install the collection, use the full name (FQCN)
Task always "changed"                              command/shell: add changed_when or creates:
```
