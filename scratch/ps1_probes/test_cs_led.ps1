$asm = [System.Reflection.Assembly]::LoadFrom("C:\Program Files (x86)\K'NEX Robotics\K'NEX_Control.dll")
$knex = New-Object KNex_Control.KNexInterface
$port = [KNex_Control.KNexConstants+Port]::USBHID64
$knex.Connect($port, [System.Net.IPAddress]::Any, [System.Net.IPAddress]::Any)

Write-Host "Turning ON Colour Sensor LED on Channel 5 (Port 6)..."
$res = $knex.ColourSensor_LED(5, $true)
Write-Host "Result: $res"

Start-Sleep -Seconds 2
$aSensors = $null; $aMotors = $null; $aOutputs = $null
$knex.GetSensorDetails([ref]$aSensors, [ref]$aMotors, [ref]$aOutputs)
$s6 = $aSensors[5]
Write-Host "Port 6 with LED ON: Raw = [$($s6.m_anRaw -join ', ')]"

Start-Sleep -Seconds 1
Write-Host "Turning OFF Colour Sensor LED..."
$knex.ColourSensor_LED(5, $false)

$knex.Disconnect()
