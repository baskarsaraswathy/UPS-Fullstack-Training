# Day 37: Linux Administration & Advanced Operations

Welcome to Day 37 of the UPS Fullstack Training program! Today's session covers essential Linux system administration concepts, including user and group management, file permissions, directory structures, advanced access controls, process monitoring, and networking utilities.

---

## 1. User Management

### Creating Users
* `sudo useradd username` — Create a basic user account.
* `sudo adduser username` — Create a user interactively (Ubuntu).
* `sudo useradd -m username` — Create a user with a home directory.
* `sudo useradd -m -s /bin/bash username` — Create a user with a Bash login shell.
* `sudo passwd username` — Set or change a user's password.
* `id username` — Display user ID and group ID details.
* `whoami` — Display the current logged-in user.
* `who` / `w` — Show currently logged-in users and their activity.
* `cat /etc/passwd` — Display all user account information.

### Modifying Users
* `sudo usermod -l new old` — Rename a user account.
* `sudo usermod -d /home/newuser -m username` — Change home directory and move files.
* `sudo usermod -s /bin/bash username` — Change user login shell.
* `sudo usermod -aG group username` — Add user to a supplementary group (always use `-aG` to prevent overwriting existing memberships).
* `sudo usermod -L username` / `sudo usermod -U username` — Lock or unlock a user account.
* `sudo passwd -l username` / `sudo passwd -u username` — Lock or unlock a user password.

### Deleting Users
* `sudo userdel username` — Delete a user account.
* `sudo userdel -r username` — Delete a user account along with its home directory.

### Important User Files
* `/etc/passwd` — User account information database.
* `/etc/shadow` — Secure encrypted password hashes and password aging data.
* `/etc/group` — Group information database.
* `/etc/gshadow` — Secure group information.

---

## 2. Group Management

### Creating & Modifying Groups
* `sudo groupadd developers` — Create a new system group.
* `sudo groupmod -n programmers developers` — Rename group from `developers` to `programmers`.
* `sudo groupmod -g 2000 programmers` — Change group GID to `2000`.
* `sudo groupdel developers` — Delete a group.

### Managing Group Memberships
* `sudo usermod -aG developers akash` — Add user to a group.
* `sudo usermod -aG developers,testers akash` — Add user to multiple supplementary groups.

### Checking Group Information
* `groups akash` — Display groups associated with a user.
* `id akash` — Show UID, GID, and group memberships.
* `cat /etc/group` — View system groups.
* `getent group developers` — Query group database entries.

---

## 3. File Permissions Management

### Permission Categories & Symbols
* **Categories:** `u` (User/Owner), `g` (Group), `o` (Others), `a` (All).
* **Basic Permissions:** `r` (Read = 4), `w` (Write = 2), `x` (Execute = 1).

### Numeric Method (`chmod`)
* `chmod 777 file.txt` — Full permissions for owner, group, and others (`rwxrwxrwx`).
* `chmod 755 file.txt` — Full permissions for owner; read/execute for group and others (`rwxr-xr-x`).
* `chmod 644 file.txt` — Read/write for owner; read-only for group and others (`rw-r--r--`).
* `chmod 700 file.txt` — Full permissions for owner only (`rwx------`).
* `chmod 600 file.txt` — Read/write for owner only (`rw-------`).

### Symbolic Method (`chmod`)
* `chmod u+x file.sh` — Add execute permission for owner.
* `chmod u-w file.txt` — Remove write permission for owner.
* `chmod g+w file.txt` — Add write permission for group.
* `chmod o-r file.txt` — Remove read permission for others.
* `chmod a+r file.txt` — Grant read permission to all users.
* `chmod u=rwx,g=rx,o=r file.txt` — Set exact permissions per category.

### Ownership Management (`chown` & `chgrp`)
* `sudo chown akash file.txt` — Change file owner.
* `sudo chown akash:developers file.txt` — Change owner and group simultaneously.
* `sudo chown -R akash:developers /home/project` — Change ownership recursively.
* `sudo chgrp developers file.txt` — Change group ownership of a file.
* `sudo chgrp -R developers /home/project` — Change group ownership recursively.

---

## 4. File and Directory Management

### Navigation & Listing
* `pwd` — Print present working directory path.
* `ls` / `ls -l` / `ls -la` — List directory contents with detailed and hidden file options.
* `cd directory` — Change current working directory.

### Creation & Manipulation
* `mkdir folder` — Create a new directory.
* `mkdir -p a/b/c` — Create nested directory structures.
* `touch file.txt` — Create an empty file.
* `cat file.txt` — Display full file contents.
* `less file.txt` — Read file page by page.
* `head file.txt` / `tail file.txt` — Display the first or last 10 lines of a file.
* `cp file.txt backup.txt` — Copy files.
* `cp -r folder backup` — Copy directories recursively.
* `mv old.txt new.txt` — Rename or move files and directories.
* `rm file.txt` / `rm -r folder` — Delete files or recursive directories.
* `find /home -name "*.txt"` — Search for files matching specific patterns.

### Redirection & Output
* `echo "Hello Linux" > file.txt` — Create or overwrite file content.
* `echo "Welcome to Linux" >> file.txt` — Append content to an existing file.

---

## 5. Advanced Permissions

### Umask
* `umask` — Check current default file creation permission mask.
* `umask 022` — Set default mask (results in new files created with `644` and directories with `755`).

### Special Permissions
* **SUID (`4000`):** Execute file with the owner's effective privileges (`sudo chmod 4755 file`).
* **SGID (`2000`):** Execute with group privileges; directories inherit parent group (`sudo chmod 2775 shared_folder`).
* **Sticky Bit (`1000`):** Restricts file deletion in shared directories like `/tmp` (`sudo chmod 1777 shared_folder`).

### Access Control Lists (ACL)
* `getfacl file.txt` — View detailed ACL permissions.
* `sudo setfacl -m u:akash:rw file.txt` — Grant specific user read/write access.
* `sudo setfacl -m g:developers:r file.txt` — Grant specific group read access.
* `sudo setfacl -x u:akash file.txt` — Remove a user's specific ACL entry.
* `sudo setfacl -b file.txt` — Remove all ACL entries.

---

## 6. Process and System Management

### Process Monitoring
* `top` / `htop` — Monitor running system processes interactively.
* `ps aux` — Display snapshots of running processes.
* `kill PID` / `kill -9 PID` — Terminate or forcefully kill a process by ID.

### System Resources & Information
* `free -h` — Check system memory usage.
* `df -h` — Check disk space utilization.
* `du -sh folder` — Check storage size of a specific folder.
* `uname -a` — Display kernel and system information.
* `hostname` — Display system hostname.
* `uptime` — Display system uptime.
* `date` — Display current date and time.
* `sudo reboot` / `sudo shutdown now` — Restart or shut down the system.

### Service Management (`systemctl`)
* `sudo systemctl status ssh` — Check status of a service.
* `sudo systemctl start ssh` — Start a service.
* `sudo systemctl stop ssh` — Stop a service.
* `sudo systemctl restart ssh` — Restart a service.
* `sudo systemctl enable ssh` — Enable a service to start at boot.
* `sudo systemctl disable ssh` — Disable a service from starting at boot.

---

## 7. Networking Commands

* `ip addr` — Display network interfaces and IP addresses.
* `ip route` — Display routing table.
* `ping google.com` — Test network connectivity.
* `hostname -I` — Display local IP addresses.
* `ss -tulnp` — Display listening ports and active socket processes.
* `curl https://example.com` — Make HTTP requests from the terminal.
* `wget URL` — Download files from the web.
* `nslookup google.com` — Perform DNS lookups.
* `traceroute google.com` — Trace network route packets take to a host.