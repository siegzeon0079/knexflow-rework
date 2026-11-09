$asm = [System.Reflection.Assembly]::LoadFrom("C:\Program Files (x86)\K'NEX Robotics\K'NEX_Control.dll")
$knex = New-Object KNex_Control.KNexInterface
$port = [KNex_Control.KNexConstants+Port]::USBHID64
$knex.Connect($port, [System.Net.IPAddress]::Any, [System.Net.IPAddress]::Any)

for ($idx = 0; $idx -lt 5; $idx++) {
    Start-Sleep -Milliseconds 600
    $aSensors = $null; $aMotors = $null; $aOutputs = $null
    $knex.GetSensorDetails([ref]$aSensors, [ref]$aMotors, [ref]$aOutputs)
    $s6 = $aSensors[5]
    $rawJoin = $s6.m_anRaw -join ", "
    Write-Host "Sample $idx - ID=$($s6.m_nSensorID), Name=$($s6.m_strName), Raw=[$rawJoin]"
}

$calValues = $knex.GetSensorCalibratedValues()
Write-Host "Port 6 Calibrated: $($calValues[5].m_fValue)"
$knex.Disconnect()
