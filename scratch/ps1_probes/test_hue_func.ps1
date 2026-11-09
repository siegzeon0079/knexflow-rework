$asm = [System.Reflection.Assembly]::LoadFrom("C:\Program Files (x86)\K'NEX Robotics\K'NEX_Control.dll")
$commsType = $asm.GetType('KNex_Control.ConnectionComms')
$sensorType = $asm.GetType('KNex_Control.Sensor')

$sensor = [Activator]::CreateInstance($sensorType, 2)
# User values from screenshot: R: 13622, G: 6065, B: 4026
$sensor.m_anRaw[0] = 7000
$sensor.m_anRaw[1] = 13622
$sensor.m_anRaw[2] = 6065
$sensor.m_anRaw[3] = 4026

$comms = [Activator]::CreateInstance($commsType)
$mHue = $commsType.GetMethod('Calibrate_ColourHue', [System.Reflection.BindingFlags]'NonPublic,Instance,Public,Static')

$hue = $mHue.Invoke($comms, @($sensor, 1))
Write-Host "Calibrate_ColourHue result for [13622, 6065, 4026] = $hue"

$table = $commsType.GetField('g_acColourLookup', [System.Reflection.BindingFlags]'NonPublic,Static,Public').GetValue($null)
$colId = $table[[int]$hue]
Write-Host "Lookup table for Hue $hue = Color ID $colId"
