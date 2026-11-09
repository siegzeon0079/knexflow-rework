$asm = [System.Reflection.Assembly]::LoadFrom("C:\Program Files (x86)\K'NEX Robotics\K'NEX_Control.dll")
$knex = New-Object KNex_Control.KNexInterface

$port = [KNex_Control.KNexConstants+Port]::USBHID64
$res = $knex.Connect($port, [System.Net.IPAddress]::Any, [System.Net.IPAddress]::Any)
Write-Host "Connect: $res"

Start-Sleep -Milliseconds 600

$voltage = $knex.GetBatteryVoltage()
$isHigh = $knex.IsHighPowerBand()
Write-Host "Battery Voltage from KnexInterface: $voltage V (HighPower: $isHigh)"

$aSensors = $null
$aMotors = $null
$aOutputs = $null
$knex.GetSensorDetails([ref]$aSensors, [ref]$aMotors, [ref]$aOutputs)
Write-Host "Motor A present: $($aMotors[0].m_nSensorID)"

$knex.Disconnect()
