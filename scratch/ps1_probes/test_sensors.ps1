$asm = [System.Reflection.Assembly]::LoadFrom("C:\Program Files (x86)\K'NEX Robotics\K'NEX_Control.dll")
$knex = New-Object KNex_Control.KNexInterface

$port = [KNex_Control.KNexConstants+Port]::USBHID64
$res = $knex.Connect($port, [System.Net.IPAddress]::Any, [System.Net.IPAddress]::Any)
Write-Host "Connected: $res"

# Wait a second for telemetry packets to stream in
Start-Sleep -Seconds 1

$aSensors = $null
$aMotors = $null
$aOutputs = $null
$knex.GetSensorDetails([ref]$aSensors, [ref]$aMotors, [ref]$aOutputs)

Write-Host "`n=== DETECTED SENSORS (1 to 7) ==="
for ($i = 0; $i -lt $aSensors.Length; $i++) {
    $s = $aSensors[$i]
    if ($s -ne $null) {
        Write-Host "Port $($i + 1): ID=$($s.m_nSensorID), Name=$($s.m_strName), Value=$($s.m_fValue), RawBase=$($s.m_nRawBase)"
        if ($s.m_anRaw) {
            Write-Host "    Raw array: $($s.m_anRaw -join ', ')"
        }
    } else {
        Write-Host "Port $($i + 1): null"
    }
}

$calValues = $knex.GetSensorCalibratedValues()
Write-Host "`n=== CALIBRATED SENSOR VALUES ==="
for ($i = 0; $i -lt $calValues.Length; $i++) {
    $s = $calValues[$i]
    Write-Host "Port $($i + 1): $($s.m_strName) = $($s.m_fValue)"
}

$knex.Disconnect()
