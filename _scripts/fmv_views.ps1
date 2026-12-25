# Builds C:\FMV\views\ as NTFS hardlinks into manuals\ (no extra disk space). Safe to delete views\ and re-run.
param([string]$Root = 'C:\FMV')
$ErrorActionPreference = 'Stop'
Add-Type -Namespace Fmv -Name Native -MemberDefinition @'
[DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
public static extern bool CreateHardLink(string lpFileName, string lpExistingFileName, IntPtr lpSecurityAttributes);
'@
$made = 0; $skip = 0; $miss = 0; $err = 0
foreach ($line in [IO.File]::ReadAllLines((Join-Path $Root '_meta\views.tsv'), [Text.Encoding]::UTF8)) {
  if (-not $line) { continue }
  $link, $target = $line -split "`t"
  $L = Join-Path $Root $link; $T = Join-Path $Root $target
  if (-not [IO.File]::Exists($T)) { $miss++; continue }
  if ([IO.File]::Exists($L)) { $skip++; continue }
  [IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($L)) | Out-Null
  if ([Fmv.Native]::CreateHardLink($L, $T, [IntPtr]::Zero)) { $made++ } else { $err++ }
}
"views: created $made, already there $skip, target missing $miss, errors $err"
