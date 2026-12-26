param(
  [string]$InitialDirectory = '',
  [string]$Prompt = 'Select PDF save directory'
)

Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName System.Drawing
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

$owner = New-Object System.Windows.Forms.Form
$owner.TopMost = $true
$owner.ShowInTaskbar = $false
$owner.Opacity = 0
$owner.StartPosition = 'CenterScreen'
$owner.Width = 1
$owner.Height = 1

$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = $Prompt
$dialog.ShowNewFolderButton = $true
if ($InitialDirectory -and (Test-Path -LiteralPath $InitialDirectory -PathType Container)) {
  $dialog.SelectedPath = $InitialDirectory
}

try {
  $result = $dialog.ShowDialog($owner)
  if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
    [Console]::Out.WriteLine($dialog.SelectedPath)
  }
} finally {
  $dialog.Dispose()
  $owner.Dispose()
}
