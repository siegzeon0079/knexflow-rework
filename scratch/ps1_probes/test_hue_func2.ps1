$asm = [System.Reflection.Assembly]::LoadFrom("C:\Program Files (x86)\K'NEX Robotics\K'NEX_Control.dll")
$knex = New-Object KNex_Control.KNexInterface

$fieldComms = [KNex_Control.KNexInterface].GetField("m_Comms", [System.Reflection.BindingFlags]'NonPublic,Instance')
$comms = $fieldComms.GetValue($knex)

$fieldSD = [KNex_Control.ConnectionComms].GetField("m_sd", [System.Reflection.BindingFlags]'NonPublic,Instance')
# If m_sd is null, instantiate it
$sdType = $asm.GetType('KNex_Control.StreamData')
$sd = [Activator]::CreateInstance($sdType)
$fieldSD.SetValue($comms, $sd)

$sensor = $sd.m_aSensors[0]
$sensor.m_anRaw[0] = 7000
$sensor.m_anRaw[1] = 13622
$sensor.m_anRaw[2] = 6065
$sensor.m_anRaw[3] = 4026

$mHue = [KNex_Control.ConnectionComms].GetMethod('Calibrate_ColourHue', [System.Reflection.BindingFlags]'NonPublic,Instance,Public,Static')

$hue = $mHue.Invoke($comms, @($sensor, 1))
Write-Host "Calibrate_ColourHue result = $hue"

$table = [KNex_Control.ConnectionComms].GetField('g_acColourLookup', [System.Reflection.BindingFlags]'NonPublic,Static,Public').GetValue($null)
$colId = $table[[int]$hue]
Write-Host "Color ID = $colId"
