Add-Type -AssemblyName System.Windows.Forms
$screens = [System.Windows.Forms.Screen]::AllScreens
for ($i = 0; $i -lt $screens.Count; $i++) {
    $s = $screens[$i]
    Write-Output "$($s.DeviceName);$($s.Primary);$($s.Bounds.X);$($s.Bounds.Y);$($s.Bounds.Width);$($s.Bounds.Height)"
}
