$asm = [System.Reflection.Assembly]::LoadFrom("C:\Program Files (x86)\K'NEX Robotics\K'NEX_Control.dll")
$knex = New-Object KNex_Control.KNexInterface
$port = [KNex_Control.KNexConstants+Port]::USBHID64
$knex.Connect($port, [System.Net.IPAddress]::Any, [System.Net.IPAddress]::Any)
Start-Sleep -Seconds 1

$comms = [KNex_Control.KNexInterface].GetField("m_Connected", [System.Reflection.BindingFlags]'NonPublic,Instance').GetValue($knex)
$m = [KNex_Control.ConnectionComms].GetMethod('Calibrate_ColourHue', [System.Reflection.BindingFlags]'NonPublic,Instance,Public,Static')

$aSensors = $null; $aMotors = $null; $aOutputs = $null
$knex.GetSensorDetails([ref]$aSensors, [ref]$aMotors, [ref]$aOutputs)
$s = $aSensors[5]

# Set raw values as observed by user
$s.m_anRaw[1] = 13622
$s.m_anRaw[2] = 6065
$s.m_anRaw[3] = 4026

$hue = $m.Invoke($comms, @($s, 1))
Write-Host "Real Calibrate_ColourHue output = $hue"

$table = [KNex_Control.ConnectionComms].GetField('g_acColourLookup', [System.Reflection.BindingFlags]'NonPublic,Static,Public').GetValue($null)
$colId = $table[[int]$hue]
Write-Host "Real Color ID = $colId"

$knex.Disconnect()
