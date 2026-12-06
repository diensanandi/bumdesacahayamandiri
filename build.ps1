$ErrorActionPreference = "Stop"
$csc = "C:\Windows\Microsoft.NET\Framework64\v4.0.30319\csc.exe"
if (-not (Test-Path $csc)) {
    throw "Compiler C# (.NET Framework 4.x) tidak ditemukan di $csc"
}

$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$outExe = Join-Path $root "BUMDES-Cahaya-Mandiri.exe"
$src = Join-Path $root "server\Program.cs"

& $csc /nologo /target:exe /optimize+ /out:"$outExe" "$src"

if ($LASTEXITCODE -ne 0) {
    throw "Kompilasi gagal dengan kode $LASTEXITCODE"
}
Write-Host "Berhasil membuat: $outExe"
