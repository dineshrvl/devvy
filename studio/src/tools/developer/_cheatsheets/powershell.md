---
lang: powershell
docs: PowerShell documentation | https://learn.microsoft.com/en-us/powershell/
docs: About topics (language reference) | https://learn.microsoft.com/en-us/powershell/module/microsoft.powershell.core/about/about
docs: Install PowerShell 7 | https://learn.microsoft.com/en-us/powershell/scripting/install/installing-powershell
---
PowerShell 7 (pwsh) runs on Windows, macOS and Linux; Windows PowerShell 5.1 still ships with Windows. Commands are Verb-Noun cmdlets that pass objects, not text, down the pipeline. Commands that change or remove things are marked; most accept -WhatIf to show what they would do.

## Getting around

### Find and learn commands
```
Get-Command *service*                  # commands matching a word
Get-Command -Module ActiveDirectory
Get-Help Get-Process -Examples         # Update-Help once (as admin) for full help
Get-Process | Get-Member               # properties and methods of the output
Get-Alias ls, dir, cat                 # aliases and what they run
$PSVersionTable.PSVersion
```

### Files and folders
```
Get-Location; Set-Location C:\Temp           # pwd / cd
Get-ChildItem -Recurse -Filter *.log         # ls -R
Get-ChildItem -Force                         # include hidden files
New-Item -ItemType Directory -Path .\out -Force
Copy-Item .\a.txt .\backup\ -Recurse
Move-Item .\a.txt .\archive\
Remove-Item .\old -Recurse -Force            # deletes without asking; try -WhatIf first
Test-Path C:\Temp\app.conf
Resolve-Path ~\Downloads
```

### Read and write files
```
Get-Content app.log -Tail 50 -Wait           # tail -f
Get-Content app.log | Select-String "ERROR"  # grep
Select-String -Path *.log -Pattern "timeout" -Context 2
Set-Content out.txt "replaces the file"
Add-Content out.txt "appends a line"
"text" | Out-File out.txt -Encoding utf8
Get-Content data.json -Raw | ConvertFrom-Json
Import-Csv users.csv | Where-Object Dept -eq "NOC"
```

## The pipeline

### Filter, sort, select
```
Get-Process | Where-Object CPU -gt 100
Get-Process | Where-Object { $_.WorkingSet64 -gt 500MB }
Get-Process | Sort-Object CPU -Descending | Select-Object -First 5 Name, CPU, Id
Get-Service | Where-Object Status -eq Running | Measure-Object
Get-ChildItem -Recurse | Measure-Object Length -Sum      # folder size in bytes
Get-ChildItem *.log | Group-Object Extension
```

### Loop and compute
```
1..5 | ForEach-Object { $_ * 2 }
Get-ChildItem *.txt | ForEach-Object { Rename-Item $_ ($_.Name -replace '\.txt$', '.md') }
1..20 | ForEach-Object -Parallel { Test-Connection "10.0.0.$_" -Count 1 -Quiet } -ThrottleLimit 10   # pwsh 7
Get-Process | Select-Object Name, @{ n = 'MemMB'; e = { [math]::Round($_.WS / 1MB) } }  # computed column
```

### Output and formatting
Format-* is for the screen only: never pipe its output into another command.
```
Get-Process | Format-Table Name, Id, CPU -AutoSize
Get-Service sshd | Format-List *
Get-Process | Out-GridView                     # sortable window (Windows)
Get-Process | Export-Csv procs.csv -NoTypeInformation
Get-Service | ConvertTo-Json -Depth 3 | Set-Content svc.json
Get-Process | ConvertTo-Html | Set-Content procs.html
```

## Language

### Variables, strings and types
```
$name = "edge-01"; $count = 3
"Host $name has $count alerts"                 # expands variables
'Literal $name'                                # no expansion
"Total: $($count * 2)"                         # expression inside a string
"{0} is {1:N1} GB" -f $name, 12.345            # format operator
[int]"42" + 1; [datetime]"2026-03-14"; [ipaddress]"10.1.2.3"
$env:PATH; $env:JAVA_HOME = "C:\jdk-21"        # environment variables (this session)
```

### Comparison operators
Case-insensitive by default; add c for case-sensitive (-ceq, -clike).
```
-eq -ne -gt -ge -lt -le
-like "web*"   -notlike          wildcards
-match '^\d+$' -notmatch         regex; captures land in $Matches
-contains / -in                  collection has a value: @(1,2,3) -contains 2 ; 2 -in 1,2,3
-replace 'old', 'new'            regex replace
-split ','   -join ','
-and -or -not  !
```

### Arrays and hashtables
```
$hosts = @("edge-01", "edge-02"); $hosts += "edge-03"; $hosts.Count; $hosts[-1]
$cfg = @{ Region = "eu-west-1"; Retries = 3 }
$cfg.Region; $cfg["Retries"] = 5; $cfg.Keys
$obj = [pscustomobject]@{ Name = "edge-01"; Up = $true }   # a real object, prints as a table
$list = [System.Collections.Generic.List[string]]::new(); $list.Add("a")
```

### Conditions, loops and switch
```
if ($count -gt 5) { "many" } elseif ($count -eq 0) { "none" } else { "few" }
foreach ($h in $hosts) { Write-Output $h }
for ($i = 0; $i -lt 3; $i++) { $i }
while (-not (Test-Path .\done.flag)) { Start-Sleep 5 }
switch -Wildcard ($name) { "edge-*" { "edge node" } default { "other" } }
$status = $up ? "UP" : "DOWN"                              # pwsh 7 ternary
$value = $maybeNull ?? "default"                           # pwsh 7 null-coalescing
```

### Functions and parameters
```
function Get-DiskFree {
    [CmdletBinding()]
    param(
        [Parameter(Mandatory)] [string] $ComputerName,
        [int] $MinFreeGB = 10
    )
    Get-CimInstance Win32_LogicalDisk -ComputerName $ComputerName -Filter "DriveType=3" |
        Where-Object { $_.FreeSpace / 1GB -lt $MinFreeGB } |
        Select-Object DeviceID, @{ n = 'FreeGB'; e = { [math]::Round($_.FreeSpace / 1GB, 1) } }
}
Get-DiskFree -ComputerName srv01 -MinFreeGB 20
```

### Errors
```
try {
    Get-Item C:\missing -ErrorAction Stop
} catch [System.Management.Automation.ItemNotFoundException] {
    Write-Warning "Not found: $($_.Exception.Message)"
} finally { "cleanup" }
$ErrorActionPreference = 'Stop'         # make every error stop the script
$Error[0] | Format-List * -Force        # last error in detail
$LASTEXITCODE                            # exit code of the last native program
```

## System administration

### Services and processes
```
Get-Service -Name *sql*
Start-Service W3SVC; Stop-Service W3SVC; Restart-Service W3SVC -Force   # stops dependants too
Set-Service W3SVC -StartupType Automatic
Get-Process -Name java | Stop-Process -Force        # kills every java process
Stop-Process -Id 4242
Start-Process notepad.exe -Verb RunAs                # run as administrator
Get-CimInstance Win32_Service | Where-Object StartMode -eq Auto | Where-Object State -ne Running
```

### Event logs
```
Get-WinEvent -LogName System -MaxEvents 50
Get-WinEvent -FilterHashtable @{ LogName = 'Application'; Level = 2; StartTime = (Get-Date).AddHours(-24) }   # errors, last day
Get-WinEvent -FilterHashtable @{ LogName = 'Security'; Id = 4625 } -MaxEvents 20   # failed logons
Get-WinEvent -ListLog * | Where-Object RecordCount -gt 0
```

### Disks, memory and system info
```
Get-Volume
Get-PSDrive -PSProvider FileSystem
Get-CimInstance Win32_OperatingSystem | Select-Object Caption, Version, LastBootUpTime
Get-ComputerInfo -Property OsName, CsTotalPhysicalMemory, WindowsVersion
Get-HotFix | Sort-Object InstalledOn -Descending | Select-Object -First 5
Get-ChildItem C:\Logs -Recurse | Sort-Object Length -Descending | Select-Object -First 10 FullName, Length
```

### Users, groups and Active Directory
The AD cmdlets come with RSAT (Settings > Optional features) or on a domain controller.
```
Get-LocalUser; Get-LocalGroupMember Administrators
New-LocalUser -Name svc_backup -NoPassword
Get-ADUser jdoe -Properties LastLogonDate, PasswordLastSet, Enabled
Get-ADUser -Filter "Enabled -eq 'true'" -SearchBase "OU=Staff,DC=corp,DC=example,DC=com"
Get-ADGroupMember "NOC Engineers" | Select-Object Name
Search-ADAccount -LockedOut | Unlock-ADAccount       # unlocks every locked account found
Add-ADGroupMember "VPN Users" -Members jdoe
```

### Scheduled tasks
```
Get-ScheduledTask | Where-Object State -eq Ready
$a = New-ScheduledTaskAction -Execute "pwsh.exe" -Argument "-File C:\Scripts\cleanup.ps1"
$t = New-ScheduledTaskTrigger -Daily -At 2am
Register-ScheduledTask -TaskName "Nightly cleanup" -Action $a -Trigger $t -User "SYSTEM"
Start-ScheduledTask -TaskName "Nightly cleanup"
Unregister-ScheduledTask -TaskName "Nightly cleanup" -Confirm:$false   # removes it
```

## Networking

### Connectivity
```
Test-Connection 8.8.8.8 -Count 4                  # ping
Test-NetConnection db01 -Port 5432                # is a TCP port open? (Windows)
Test-NetConnection example.com -TraceRoute
Resolve-DnsName example.com -Type MX
Get-NetIPAddress -AddressFamily IPv4
Get-NetTCPConnection -State Listen | Sort-Object LocalPort
Get-NetTCPConnection -LocalPort 8080 | Select-Object OwningProcess   # which process owns a port
```

### Web requests
```
Invoke-RestMethod https://api.example.com/status          # parses JSON into objects
Invoke-RestMethod -Method Post -Uri $url -Body (@{ name = "x" } | ConvertTo-Json) -ContentType 'application/json'
Invoke-RestMethod $url -Headers @{ Authorization = "Bearer $token" }
Invoke-WebRequest $url -OutFile .\file.zip                 # download
(Invoke-WebRequest $url).StatusCode
```

### Firewall
```
Get-NetFirewallRule -Enabled True | Where-Object Direction -eq Inbound
New-NetFirewallRule -DisplayName "App 8443" -Direction Inbound -Protocol TCP -LocalPort 8443 -Action Allow
Remove-NetFirewallRule -DisplayName "App 8443"
```

## Remoting and scripts

### Run on other machines
```
Enter-PSSession -ComputerName srv01                         # interactive
Invoke-Command -ComputerName srv01, srv02 -ScriptBlock { Get-Service W3SVC }
Invoke-Command -HostName linux01 -UserName ops -ScriptBlock { uname -a }   # over SSH (pwsh 7)
$s = New-PSSession srv01; Copy-Item .\app.zip -Destination C:\Temp -ToSession $s
```

### Scripts, profiles and execution policy
```
.\deploy.ps1 -Environment staging
Set-ExecutionPolicy RemoteSigned -Scope CurrentUser   # allow local scripts (a security setting)
Unblock-File .\downloaded.ps1                           # clear the "from the internet" mark
$PROFILE                                                # your profile script path
notepad $PROFILE
Start-Transcript -Path .\session.log; Stop-Transcript   # record a session
```

### Modules
```
Get-Module -ListAvailable
Install-Module Az -Scope CurrentUser                     # PowerShell Gallery
Install-PSResource Microsoft.Graph -Scope CurrentUser    # newer PSResourceGet
Import-Module ActiveDirectory
Update-Module Az
```
