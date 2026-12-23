$ErrorActionPreference = 'Stop'

$desktop = [Environment]::GetFolderPath('Desktop')
$target = Join-Path $PSScriptRoot '..\release\Orbit-Calculator-1.0.0-portable.exe'
$target = (Resolve-Path $target).Path
$linkPath = Join-Path $desktop 'Orbit Calculator.lnk'

$shell = New-Object -ComObject WScript.Shell
$shortcut = $shell.CreateShortcut($linkPath)
$shortcut.TargetPath = $target
$shortcut.WorkingDirectory = Split-Path $target -Parent
$shortcut.IconLocation = "$target,0"
$shortcut.Description = 'Orbit Calculator'
$shortcut.Save()

Write-Output "Shortcut created: $linkPath"
Write-Output "Target: $target"
