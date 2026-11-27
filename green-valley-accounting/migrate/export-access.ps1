# Export the legacy Access tables to NDJSON for migrate/run.ts
# Usage: powershell -ExecutionPolicy Bypass -File migrate\export-access.ps1 -MdbPath "C:\path\old.mdb" -OutDir "C:\path\out"
# Opens the database read-only. Needs the Microsoft Access Database Engine (ACE OLEDB 12 or 16).
# This file is ASCII on purpose: Arabic table/column names live in access-tables.json (UTF-8).
param(
  [Parameter(Mandatory = $true)][string]$MdbPath,
  [Parameter(Mandatory = $true)][string]$OutDir
)
$ErrorActionPreference = "Stop"
New-Item -ItemType Directory -Force $OutDir | Out-Null
$spec = [IO.File]::ReadAllText((Join-Path $PSScriptRoot "access-tables.json"), [Text.Encoding]::UTF8) | ConvertFrom-Json
$provider = "Microsoft.ACE.OLEDB.16.0"
$c = New-Object System.Data.OleDb.OleDbConnection("Provider=$provider;Data Source=$MdbPath;Mode=Read")
try { $c.Open() } catch {
  $provider = "Microsoft.ACE.OLEDB.12.0"
  $c = New-Object System.Data.OleDb.OleDbConnection("Provider=$provider;Data Source=$MdbPath;Mode=Read")
  $c.Open()
}
foreach ($t in $spec) {
  $cmd = $c.CreateCommand(); $cmd.CommandText = "SELECT * FROM [" + $t.table + "]"
  $r = $cmd.ExecuteReader()
  $sw = New-Object System.IO.StreamWriter((Join-Path $OutDir "$($t.name).ndjson"), $false, (New-Object System.Text.UTF8Encoding($false)))
  $n = 0
  while ($r.Read()) {
    $o = [ordered]@{}
    foreach ($col in $t.cols) {
      $v = $r[$col]
      if ($v -is [System.DBNull]) { $v = $null }
      elseif ($v -is [datetime]) { $v = $v.ToString("yyyy-MM-dd") }
      $o[$col] = $v
    }
    $sw.WriteLine(($o | ConvertTo-Json -Compress -Depth 3))
    $n++
  }
  $sw.Close(); $r.Close()
  Write-Host "$($t.name): $n"
}
$c.Close()
Write-Host "Done -> $OutDir"
