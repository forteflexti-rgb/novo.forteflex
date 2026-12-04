# Registra o agente no Agendador de Tarefas do Windows (roda a cada N minutos,
# mesmo sem ninguém logado, e volta sozinho após reiniciar o PC).
# Execute no PowerShell como Administrador, dentro desta pasta:
#   .\instalar-tarefa.ps1                 (a cada 20 minutos)
#   .\instalar-tarefa.ps1 -Minutos 30
#   .\instalar-tarefa.ps1 -Remover
param([int]$Minutos = 20, [switch]$Remover)

$nome = 'IROG - Sincronizacao Iniflex'
if ($Remover) {
  Unregister-ScheduledTask -TaskName $nome -Confirm:$false
  Write-Host "Tarefa '$nome' removida."
  return
}

$node = (Get-Command node -ErrorAction Stop).Source
$pasta = $PSScriptRoot
$acao = New-ScheduledTaskAction -Execute $node -Argument "`"$pasta\sync.mjs`" uma-vez" -WorkingDirectory $pasta
$gatilho = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) -RepetitionInterval (New-TimeSpan -Minutes $Minutos)
$config = New-ScheduledTaskSettingsSet -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 30) `
  -StartWhenAvailable -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries
$usuario = New-ScheduledTaskPrincipal -UserId 'SYSTEM' -LogonType ServiceAccount -RunLevel Highest

Register-ScheduledTask -TaskName $nome -Action $acao -Trigger $gatilho -Settings $config -Principal $usuario -Force | Out-Null
Write-Host "Tarefa '$nome' registrada: a cada $Minutos minutos. Logs em $pasta\logs"
