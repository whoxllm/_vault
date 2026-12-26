# >_vault mirror: download -> verify zip -> extract -> verify every file -> delete zip.
# Resumable: re-run any time; finished archives are listed in _meta\done_archives.txt.
# Run from the vault folder: powershell -ExecutionPolicy Bypass -File _scripts\fmv_download.ps1
# EPUB copies are skipped unless you add -WithEpub (they add about 27 GB and the app does not use them).
param([string]$Root = (Split-Path -Parent $PSScriptRoot), [string]$Tag = 'vault-2026-11-09', [switch]$WithEpub)
$ErrorActionPreference = 'Stop'
# keep the laptop awake (not the screen) while this runs
Add-Type -Namespace Fmv -Name Power -MemberDefinition '[DllImport("kernel32.dll")] public static extern uint SetThreadExecutionState(uint f);'
[Fmv.Power]::SetThreadExecutionState([uint32]2147483649) | Out-Null
$curl = 'C:\Program Files\Git\mingw64\bin\curl.exe'; if (-not (Test-Path $curl)) { $curl = 'curl.exe' }
$base = "https://github.com/mobius29er/militaryManuals/releases/download/$Tag"
# Two sets: the source archive, and the manuals added later, hosted on this project's own release.
$sets = @(
  @{ Base = $base; Archives = 'archives.tsv'; Members = 'members.tsv' },
  @{ Base = 'https://github.com/whoxllm/_vault/releases/download/manuals-additions-2026-12'; Archives = 'additions-archives.tsv'; Members = 'additions-members.tsv' }
)
$dl = Join-Path $Root '_downloads'; $meta = Join-Path $Root '_meta'
$log = Join-Path $meta 'download_log.txt'; $done = Join-Path $meta 'done_archives.txt'; $status = Join-Path $meta 'STATUS.txt'
[IO.Directory]::CreateDirectory($dl) | Out-Null
function Log($m) { $l = '{0:yyyy-MM-dd HH:mm:ss} {1}' -f (Get-Date), $m; Add-Content -LiteralPath $log $l; Write-Host $l }
function Sha($p) { (Get-FileHash -LiteralPath $p -Algorithm SHA256).Hash.ToLower() }

$archives = @(); $members = @{}
foreach ($set in $sets) {
  $archives += Import-Csv -LiteralPath (Join-Path $meta $set.Archives) -Delimiter "`t" -Header Name, Bytes, Sha |
              Select-Object *, @{ n = 'Base'; e = { $set.Base } }
  Import-Csv -LiteralPath (Join-Path $meta $set.Members) -Delimiter "`t" -Header Archive, Member, Bytes, Sha |
    Group-Object Archive | ForEach-Object { $members[$_.Name] = $_.Group }
}
$finished = @{}; if (Test-Path -LiteralPath $done) { Get-Content -LiteralPath $done | ForEach-Object { $finished[$_] = 1 } }

# index.json (full metadata, kept with the archive)
$idx = Join-Path $meta 'index.json'
$want = ((Get-Content -LiteralPath (Join-Path $meta 'SHA256SUMS')) | Where-Object { $_ -match 'index\.json$' }) -split '\s+' | Select-Object -First 1
if (-not (Test-Path -LiteralPath $idx) -or (Sha $idx) -ne $want) {
  & $curl -sSL --fail --retry 5 -o $idx "$base/index.json"; if ((Sha $idx) -ne $want) { Log 'FAIL index.json hash mismatch' } else { Log 'OK index.json' }
}

$i = 0; $failed = @()
foreach ($a in $archives) {
  $i++
  if ($finished.ContainsKey($a.Name)) { continue }
  Set-Content -LiteralPath $status ("Working {0}/{1}: {2}   ({3:yyyy-MM-dd HH:mm})" -f $i, $archives.Count, $a.Name, (Get-Date))
  $zp = Join-Path $dl $a.Name; $ok = $false
  for ($try = 1; $try -le 4 -and -not $ok; $try++) {
    $have = if (Test-Path -LiteralPath $zp) { (Get-Item -LiteralPath $zp).Length } else { 0 }
    if ($have -lt [int64]$a.Bytes) { & $curl -sSL --fail --retry 5 --retry-delay 10 -C - -o $zp "$($a.Base)/$($a.Name)" }
    if ((Test-Path -LiteralPath $zp) -and (Sha $zp) -eq $a.Sha) { $ok = $true }
    else { Log "RETRY $($a.Name) attempt $try (hash/size mismatch)"; Remove-Item -LiteralPath $zp -ErrorAction SilentlyContinue }
  }
  if (-not $ok) { Log "FAIL $($a.Name) download"; $failed += $a.Name; continue }

  if ($WithEpub) { & tar.exe -xf $zp -C $Root } else { & tar.exe -xf $zp -C $Root --exclude '*.epub' }
  if ($LASTEXITCODE -ne 0) { Log "FAIL $($a.Name) extract (tar exit $LASTEXITCODE)"; $failed += $a.Name; continue }

  $bad = @()
  foreach ($m in $members[$a.Name]) {
    if (-not $WithEpub -and $m.Member -like '*.epub') { continue }
    $p = Join-Path $Root ($m.Member -replace '/', '\')
    if (-not (Test-Path -LiteralPath $p) -or (Sha $p) -ne $m.Sha) { $bad += $m.Member }
  }
  if ($bad.Count) { Log "FAIL $($a.Name) $($bad.Count) file(s) bad: $($bad[0..4] -join ', ')"; $failed += $a.Name; continue }

  Remove-Item -LiteralPath $zp
  Add-Content -LiteralPath $done $a.Name
  Log ("OK {0} ({1} files, {2:N2} GB) [{3}/{4}]" -f $a.Name, @($members[$a.Name]).Count, ($a.Bytes / 1GB), $i, $archives.Count)
}
$n = if (Test-Path -LiteralPath $done) { @(Get-Content -LiteralPath $done).Count } else { 0 }
$msg = "DONE {0:yyyy-MM-dd HH:mm}: {1}/{2} archives verified and extracted. Failed this run: {3}" -f (Get-Date), $n, $archives.Count, ($(if ($failed) { $failed -join ', ' } else { 'none' }))
Set-Content -LiteralPath $status $msg; Log $msg

