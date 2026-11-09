$ErrorActionPreference = 'Stop'
$directory = Join-Path 'C:\Program Files (x86)' "K'NEX Robotics"
$controlAssembly = [Reflection.Assembly]::LoadFrom((Join-Path $directory "K'NEX_Control.dll"))
$supportAssembly = [Reflection.Assembly]::LoadFrom((Join-Path $directory "K'NEX_SupportClasses.dll"))
$applicationAssembly = [Reflection.Assembly]::LoadFrom((Join-Path $directory "K'Nex Robotics.exe"))
$flags = [Reflection.BindingFlags]'Public,NonPublic,Instance,Static'
$messageType = $supportAssembly.GetType('KNex_SupportClasses.MT')
$messageType.GetField('m_SortedIDs', $flags).SetValue($null, [string[]]@())
$messageType.GetField('m_References', $flags).SetValue($null, [string[]]@())
$audioDirectory = Join-Path $env:TEMP 'knexflow-sound-only-test'
New-Item -ItemType Directory -Path $audioDirectory -Force | Out-Null

function Set-Field($Object, $Name, $Value) {
  $Object.GetType().GetField($Name, $flags).SetValue($Object, $Value)
}

function Get-Field($Object, $Name) {
  return ,$Object.GetType().GetField($Name, $flags).GetValue($Object)
}

function Get-StaticField($Name) {
  return ,$applicationAssembly.GetType('Go.CompileImage').GetField($Name, $flags).GetValue($null)
}

function Set-StaticField($Name, $Value) {
  $applicationAssembly.GetType('Go.CompileImage').GetField($Name, $flags).SetValue($null, $Value)
}

function Write-Wave($Path, $Notes, $NoteSeconds) {
  $sampleRate = 8000
  $samples = [System.Collections.Generic.List[System.Int16]]::new()
  $fadeSamples = [int]($sampleRate * 0.012)
  foreach ($frequency in $Notes) {
    $count = [int]($sampleRate * $NoteSeconds)
    for ($i = 0; $i -lt $count; $i++) {
      $fade = [Math]::Min(1.0, [Math]::Min(($i + 1) / $fadeSamples, ($count - $i) / $fadeSamples))
      $phase = 2.0 * [Math]::PI * $frequency * $i / $sampleRate
      $sample = 0.28 * $fade * (0.78 * [Math]::Sin($phase) + 0.22 * [Math]::Sin(2.0 * $phase))
      $samples.Add([System.Int16][Math]::Round($sample * 32767))
    }
    $gap = [int]($sampleRate * 0.035)
    for ($i = 0; $i -lt $gap; $i++) { $samples.Add([System.Int16]0) }
  }

  $stream = [IO.File]::Create($Path)
  try {
    $writer = [IO.BinaryWriter]::new($stream)
    try {
      $dataLength = $samples.Count * 2
      $writer.Write([Text.Encoding]::ASCII.GetBytes('RIFF'))
      $writer.Write([int](36 + $dataLength))
      $writer.Write([Text.Encoding]::ASCII.GetBytes('WAVE'))
      $writer.Write([Text.Encoding]::ASCII.GetBytes('fmt '))
      $writer.Write([int]16)
      $writer.Write([System.Int16]1)
      $writer.Write([System.Int16]1)
      $writer.Write([int]$sampleRate)
      $writer.Write([int]($sampleRate * 2))
      $writer.Write([System.Int16]2)
      $writer.Write([System.Int16]16)
      $writer.Write([Text.Encoding]::ASCII.GetBytes('data'))
      $writer.Write([int]$dataLength)
      foreach ($sample in $samples) { $writer.Write([System.Int16]$sample) }
    } finally {
      $writer.Dispose()
    }
  } finally {
    $stream.Dispose()
  }
  return [TimeSpan]::FromSeconds($samples.Count / $sampleRate)
}

function New-MotorOutput($Y, $Direction, $Power, $Types) {
  $item = [Activator]::CreateInstance(
    $applicationAssembly.GetType('Go.FlowChartItem_Output'),
    @([Drawing.Point]::new(55, $Y))
  )
  $parameters = [Activator]::CreateInstance(
    $applicationAssembly.GetType('Go.FlowChartItem_Output+FCOutputParameters'),
    @([Enum]::ToObject($Types.Output, 1))
  )
  (Get-Field $parameters 'm_abMotorSet').SetValue($true, 0)
  (Get-Field $parameters 'm_anMotorDir').SetValue([int]$Direction, 0)
  (Get-Field $parameters 'm_astrMotorPowerExpr').SetValue([string]$Power, 0)
  Set-Field $parameters 'm_nMotorAction' ([Enum]::ToObject($Types.MotorAction, 1))
  Set-Field $parameters 'm_strActionExpression' '0'
  Set-Field $parameters 'm_bWaitForMotorsToFinish' $false
  Set-Field $item 'm_parameters' $parameters
  return $item
}

$audioPath = Join-Path $audioDirectory 'generated-tone-sequence.wav'
$tuneDuration = Write-Wave $audioPath @(523, 659, 784, 1047, 784, 659, 587, 698, 880, 1047) 0.96
$program = [Activator]::CreateInstance($applicationAssembly.GetType('Go.ControlProgram'))
Set-Field $program 'm_strProgramName' 'Sound-only 10 Second Tune'
Set-Field $program 'm_dtSaved' ([DateTime]::Now)
$flowCharts = [Collections.ArrayList]::new()
Set-Field $program 'm_alFlowCharts' $flowCharts
$flowChart = [Activator]::CreateInstance($applicationAssembly.GetType('Go.FlowChart'))
$items = [Collections.ArrayList]::new()
Set-Field $flowChart 'm_alFCI' $items
$compileFlowChartsType = [Type]::GetType('System.Collections.Generic.List`1').
  MakeGenericType($applicationAssembly.GetType('Go.FlowChart'))
$compileFlowCharts = [Activator]::CreateInstance($compileFlowChartsType)
$compileFlowCharts.Add($flowChart)
Set-Field $program 'm_lfcCompileFlowCharts' $compileFlowCharts

$sensorIdType = $controlAssembly.GetType('KNex_Control.Sensors+SensorID')
$motorIds = [Array]::CreateInstance($sensorIdType, 4)
$motorIds.SetValue([Enum]::ToObject($sensorIdType, 16), 0)
Set-Field $program 'm_anMotorIDs' $motorIds
Set-Field $program 'm_anSensorIDs' ([Array]::CreateInstance($sensorIdType, 7))
Set-Field $program 'm_anOutputIDs' ([Array]::CreateInstance($sensorIdType, 2))
$sensitivityType = $controlAssembly.GetType('KNex_Control.Sensors+ColourSensitivity')
Set-Field $program 'm_anColourSensitivity' ([Array]::CreateInstance($sensitivityType, 6))
Set-Field $program 'm_abColourLEDOn' ([bool[]]::new(6))
$flowCharts.Add($flowChart) | Out-Null

$start = [Activator]::CreateInstance(
  $applicationAssembly.GetType('Go.FlowChartItem_Start'),
  @([Drawing.Point]::new(40, 10))
)
$startParameters = [Activator]::CreateInstance(
  $applicationAssembly.GetType('Go.FlowChartItem_Start+FCStartParameters'),
  @([Enum]::ToObject($applicationAssembly.GetType('Go.FlowChartItem_Start+StartType'), 0), 'Untitled1')
)
Set-Field $start 'm_parameters' $startParameters
$types = @{
  Output = $applicationAssembly.GetType('Go.FlowChartItem_Output+OutputType')
  Sound = $applicationAssembly.GetType('Go.FlowChartItem_Output+SoundType')
  MotorAction = $controlAssembly.GetType('KNex_Control.KNexConstants+MotorAction')
}
$sound = [Activator]::CreateInstance(
  $applicationAssembly.GetType('Go.FlowChartItem_Output'),
  @([Drawing.Point]::new(55, 80))
)
$soundParameters = [Activator]::CreateInstance(
  $applicationAssembly.GetType('Go.FlowChartItem_Output+FCOutputParameters'),
  @([Enum]::ToObject($types.Output, 3))
)
Set-Field $soundParameters 'm_strSoundFile' $audioPath
Set-Field $soundParameters 'm_nSoundType' ([Enum]::ToObject($types.Sound, 1))
Set-Field $soundParameters 'm_nSoundVolume' 100
Set-Field $soundParameters 'm_tsSoundDuration' $tuneDuration
Set-Field $sound 'm_parameters' $soundParameters
$stop = [Activator]::CreateInstance(
  $applicationAssembly.GetType('Go.FlowChartItem_Stop'),
  @([Drawing.Point]::new(60, 160))
)
$stopParameters = [Activator]::CreateInstance(
  $applicationAssembly.GetType('Go.FlowChartItem_Stop+FCStopParameters'),
  @([Enum]::ToObject($applicationAssembly.GetType('Go.FlowChartItem_Stop+StopType'), 0))
)
Set-Field $stop 'm_parameters' $stopParameters
$start.SetNextItem(0, $sound)
$sound.SetNextItem(0, $stop)
foreach ($item in @($start, $sound, $stop)) { $items.Add($item) | Out-Null }

$compileType = $applicationAssembly.GetType('Go.CompileImage')
$compileForType = $compileType.GetNestedType('CompileFor', [Reflection.BindingFlags]'Public,NonPublic')
Set-StaticField 'm_nCompileFor' ([Enum]::Parse($compileForType, 'DownLoad'))
Set-StaticField 'm_nThreadToFollow' 0
Set-StaticField 'm_mapVariablesToNames' ([Activator]::CreateInstance($applicationAssembly.GetType('Go.Map_VariablesToNames')))
Set-StaticField 'm_mapFlowChartItemIndexToItem' ([Activator]::CreateInstance($applicationAssembly.GetType('Go.Map_FlowChartItemIndexToItem')))
$genericList = [Type]::GetType('System.Collections.Generic.List`1')
$flowItemType = $applicationAssembly.GetType('Go.FlowChartItemBase')
Set-StaticField 'm_dictMapSoundIDToSimSound' ([Activator]::CreateInstance(([Type]::GetType('System.Collections.Generic.Dictionary`2')).MakeGenericType([int], [string])))
Set-StaticField 'm_lfcibError' ([Activator]::CreateInstance($genericList.MakeGenericType($flowItemType)))
Set-StaticField 'm_lfixupStarts' ([Activator]::CreateInstance($genericList.MakeGenericType($compileType.GetNestedType('FixupLink', [Reflection.BindingFlags]'Public,NonPublic'))))
Set-StaticField 'm_lfcibDecisionGotos' ([Activator]::CreateInstance($genericList.MakeGenericType($flowItemType)))
Set-StaticField 'm_abControlProgram' ([byte[]]::new(32768))
Set-StaticField 'm_abImages' ([byte[]]::new(32768))
Set-StaticField 'm_abSound' ([byte[]]::new(131072))
Set-StaticField 'm_nControlProgramUsableLength' 136
$applicationAssembly.GetType('Go.DS').GetField('m_cpEditing', $flags).SetValue($null, $program)

$stages = @(
  'Compile_CreateFlowchartItemMap',
  'Compile_CreateVariableMap',
  'Compile_CheckUsedVariablesHaveAssignments',
  'Compile_ImageItems',
  'Compile_SoundItems',
  'Compile_AddSensorRequirements',
  'Compile_AddDate',
  'Compile_AddCPName',
  'Compile_Pass1',
  'Compile_Pass2',
  'Compile_LinkPass',
  'Compile_AddChecksum_ControlProgram'
)
foreach ($stage in $stages) {
  $method = $compileType.GetMethod($stage, $flags)
  try {
    if ($stage -eq 'Compile_Pass1') {
      foreach ($chart in $compileFlowCharts) { $method.Invoke($null, @($program, $chart)) | Out-Null }
    } elseif ($method.GetParameters().Count -eq 0) {
      $method.Invoke($null, @()) | Out-Null
    } else {
      $method.Invoke($null, @($program)) | Out-Null
    }
  } catch {
    throw "$stage failed: $($_.Exception.InnerException)"
  }
  $errorMessage = Get-StaticField 'm_strErrorMessage'
  if ($errorMessage) { throw "$stage failed: $errorMessage" }
  Write-Output "Completed $stage"
}

$manifest = @{
  slot = 2
  name = 'Sound-only 10 Second Tune'
  controlProgram = Get-StaticField 'm_abControlProgram'
  controlProgramLength = Get-StaticField 'm_nControlProgramUsableLength'
  controlProgramChecksum = Get-StaticField 'm_nControlProgramChecksum'
  imageArea = Get-StaticField 'm_abImages'
  imageLength = Get-StaticField 'm_nImagesUsableLength'
  imageChecksum = Get-StaticField 'm_nImagesChecksum'
  soundArea = Get-StaticField 'm_abSound'
  soundLength = Get-StaticField 'm_nSoundUsableLength'
  soundChecksum = Get-StaticField 'm_nSoundChecksum'
  tuneDuration = $tuneDuration.TotalSeconds
}
$manifestPath = Join-Path $env:TEMP 'knexflow-sound-only-slot2.json'
[IO.File]::WriteAllText($manifestPath, ($manifest | ConvertTo-Json -Compress))
Write-Output "Compiled control length=$($manifest.controlProgramLength), sound length=$($manifest.soundLength), checksum=$($manifest.soundChecksum)"
Write-Output "Sound-only tune duration: $($manifest.tuneDuration)s; no motor commands are included."
Write-Output "Manifest=$manifestPath"
