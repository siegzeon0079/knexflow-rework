$asm = [System.Reflection.Assembly]::LoadFrom("C:\Program Files (x86)\K'NEX Robotics\K'NEX_Control.dll")
$type = $asm.GetType('KNex_Control.ConnectionComms')
$m = $type.GetMethod('Calibrate_ColourHue', [System.Reflection.BindingFlags]'NonPublic,Instance,Public,Static')

$knex = New-Object KNex_Control.KNexInterface
$port = [KNex_Control.KNexConstants+Port]::USBHID64
$knex.Connect($port, [System.Net.IPAddress]::Any, [System.Net.IPAddress]::Any)
Start-Sleep -Seconds 1

$fieldComms = [KNex_Control.KNexInterface].GetField("m_Connected", [System.Reflection.BindingFlags]'NonPublic,Instance')
$comms = $fieldComms.GetValue($knex)

$fieldSD = [KNex_Control.ConnectionComms].GetField("m_sd", [System.Reflection.BindingFlags]'NonPublic,Instance')
$sd = $fieldSD.GetValue($comms)

$sensor = $sd.m_aSensors[5] # Port 6
$sensor.m_nSensorID = 2
$sensor.m_anRaw[0] = 7000
$sensor.m_anRaw[1] = 13622
$sensor.m_anRaw[2] = 6065
$sensor.m_anRaw[3] = 4026

$hue = $m.Invoke($comms, @($sensor, 1))
Write-Host "Real Calibrate_ColourHue output = $hue"

$table = [KNex_Control.ConnectionComms].GetField('g_acColourLookup', [System.Reflection.BindingFlags]'NonPublic,Static,Public').GetValue($null)
$colId = $table[[int]$hue]
Write-Host "Real Color ID = $colId"

$knex.Disconnect()
