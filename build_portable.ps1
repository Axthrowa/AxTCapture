$baseDir = "c:\Users\Axthrowa\Desktop\Projeler\axt-capture"
$distDir = Join-Path $baseDir "dist-installer"
$portableDir = Join-Path $distDir "AxTCapture-v1.0.0-Portable"

if (Test-Path $portableDir) {
    Remove-Item -Recurse -Force $portableDir
}

New-Item -ItemType Directory -Force -Path $portableDir | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $portableDir "bin") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $portableDir "client\dist") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $portableDir "data") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $portableDir "data\clips") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $portableDir "data\screenshots") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $portableDir "data\recordings") | Out-Null

Copy-Item (Join-Path $baseDir "AxTCapture.exe") $portableDir
Copy-Item (Join-Path $baseDir "start-capture.bat") $portableDir
Copy-Item (Join-Path $baseDir "README.md") $portableDir
Copy-Item (Join-Path $baseDir "bin\node.exe") (Join-Path $portableDir "bin")
Copy-Item -Recurse (Join-Path $baseDir "server") $portableDir
Copy-Item -Recurse (Join-Path $baseDir "client\dist\*") (Join-Path $portableDir "client\dist")

$zipPath = Join-Path $distDir "AxTCapture-v1.0.0-Portable.zip"
if (Test-Path $zipPath) {
    Remove-Item -Force $zipPath
}

Write-Host "Creating Portable ZIP..."
Compress-Archive -Path "$portableDir\*" -DestinationPath $zipPath -CompressionLevel Optimal

Write-Host "Portable package created successfully at: $zipPath"
