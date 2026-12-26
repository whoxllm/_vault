<#
.SYNOPSIS
  Copy the vault to a drive (e.g. the FMV-DATA exFAT partition), leaving out
  EPUBs, the NTFS hard-link views\ folder, the old UI drafts, the _build\ tool folder,
  unfinished downloads (_downloads\) and git's own folder (.git\).
  Map data in tiles\ is copied as is (run the map data scripts first).

.EXAMPLE
  .\make_drive_copy.ps1 -Dest E:\            # copy / update
  .\make_drive_copy.ps1 -Dest E:\ -List      # dry run: show what would copy
  .\make_drive_copy.ps1 -Dest E:\ -Mirror    # also delete files on E:\ that are gone from the source

.NOTES
  Never copies views\ : on exFAT the hard links would become full copies.
  Never deletes anything in the source folder.
#>
param(
  [Parameter(Mandatory = $true)][string]$Dest,
  [string]$Source = (Split-Path -Parent $PSScriptRoot),
  [switch]$List,
  [switch]$Mirror
)

$ErrorActionPreference = 'Stop'
$Source = (Resolve-Path $Source).Path.TrimEnd('\')
$Dest   = $Dest.TrimEnd('\')
if ($Dest.Length -eq 2 -and $Dest[1] -eq ':') { $Dest += '\' }   # "E:" -> "E:\"

if (-not (Test-Path (Join-Path $Source 'index.html'))) { throw "No index.html in $Source - is this the vault folder?" }
if ($Dest.TrimEnd('\') -ieq $Source) { throw "Destination is the source folder." }
if (-not (Test-Path $Dest)) { New-Item -ItemType Directory -Path $Dest | Out-Null }

$excludeDirs  = @((Join-Path $Source 'views'), (Join-Path $Source '.claude'), (Join-Path $Source '_build'), (Join-Path $Source '_downloads'), (Join-Path $Source '.git'), '__pycache__')
$excludeFiles = @('*.epub', 'index.previous.html', 'index.v*.html', 'Thumbs.db', 'desktop.ini')

$rcArgs = @($Source, $Dest, '/E', '/R:2', '/W:2', '/NP', '/NDL', '/MT:8', '/FFT', '/XJ',
          '/XD') + $excludeDirs + @('/XF') + $excludeFiles
if ($Mirror) { $rcArgs = @($Source, $Dest, '/MIR') + $rcArgs[3..($rcArgs.Length - 1)] }
if ($List)   { $rcArgs += '/L' }

# Space check (skip in dry run)
if (-not $List) {
  $need = (Get-ChildItem $Source -Recurse -File -ErrorAction SilentlyContinue |
           Where-Object { $_.Extension -ne '.epub' -and $_.FullName -notlike "$Source\views\*" -and
                          $_.FullName -notlike "$Source\.claude\*" -and $_.FullName -notlike "$Source\_build\*" } |
           Measure-Object Length -Sum).Sum
  $root = [IO.Path]::GetPathRoot((Resolve-Path $Dest).Path)
  $free = (New-Object IO.DriveInfo $root).AvailableFreeSpace
  "Need about {0:N1} GB, {1} has {2:N1} GB free." -f ($need / 1GB), $root, ($free / 1GB)
  if ($need -gt $free) { Write-Warning "Not enough free space for a fresh copy (fine if this updates an existing copy)." }
}

"robocopy " + ($rcArgs -join ' ')
& robocopy @rcArgs
$rc = $LASTEXITCODE
if ($rc -ge 8) { throw "robocopy failed with exit code $rc" }
"Done (robocopy code $rc)."
exit 0
