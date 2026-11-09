$asm = [System.Reflection.Assembly]::LoadFrom("C:\Program Files (x86)\K'NEX Robotics\K'NEX_Control.dll")
$knex = New-Object KNex_Control.KNexInterface

$port = [KNex_Control.KNexConstants+Port]::USBHID64
$res = $knex.Connect($port, [System.Net.IPAddress]::Any, [System.Net.IPAddress]::Any)
Write-Host "Connected: $res"

Write-Host "Running Motor A forward at speed 50 (Indefinite)..."
$actionIndefinite = [KNex_Control.KNexConstants+MotorAction]::Indefinite
$knex.SetMotorValue(0, $actionIndefinite, [float]0.0, [sbyte]50)

Start-Sleep -Seconds 2

Write-Host "Stopping Motor A with Action=Indefinite, Speed=0..."
$knex.SetMotorValue(0, $actionIndefinite, [float]0.0, [sbyte]0)

Start-Sleep -Seconds 1
Write-Host "Done test."
$knex.Disconnect()
