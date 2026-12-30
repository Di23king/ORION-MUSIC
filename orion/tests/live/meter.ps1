# Read the Windows default render endpoint peak level. No recording, no changes to volume.
param([int]$Seconds = 70)
Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;
namespace OrionAudio {
[ComImport,Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")] class Enumerator {}
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Devices {
  void EnumAudioEndpoints();
  void GetDefaultAudioEndpoint(int direction,int role,out Device device);
}
[Guid("D666063F-1587-4E43-81F1-B948E807363F"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Device { void Activate(ref Guid iid, uint cls,IntPtr args,[MarshalAs(UnmanagedType.IUnknown)]out object obj); }
[Guid("C02216F6-8C67-4B5B-9D00-D008E73E0064"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Meter { void GetPeakValue(out float peak); }
[Guid("77AA99A0-1BD6-484F-8BC7-2C654C9A9B6F"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Manager {
  void GetAudioSessionControl();void GetSimpleAudioVolume();void GetSessionEnumerator(out Sessions list);
}
[Guid("E2F5BB11-0570-40CA-ACDD-3AA01277DEE8"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Sessions {void GetCount(out int n);void GetSession(int i,[MarshalAs(UnmanagedType.IUnknown)]out object session);}
[Guid("bfb7ff88-7239-4fc9-8fa2-07c950be9c6d"),InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface Control {
  void GetState(); void GetDisplayName(); void SetDisplayName(); void GetIconPath(); void SetIconPath();
  void GetGroupingParam(); void SetGroupingParam(); void Register(); void Unregister();
  void GetSessionIdentifier(); void GetSessionInstanceIdentifier(); void GetProcessId(out uint pid);
}
public class Output {
  Manager manager;

  public Output() {
    Device output;
    ((Devices)new Enumerator()).GetDefaultAudioEndpoint(0,1,out output);
    var id=typeof(Manager).GUID;
    object obj;
    output.Activate(ref id,23,IntPtr.Zero,out obj);
    manager=(Manager)obj;
  }
  public float Peak(int[] ids){
    Sessions list;manager.GetSessionEnumerator(out list);
    int n; list.GetCount(out n);
    float max=0;
    for(int i=0;i<n;i++) {
      object obj;list.GetSession(i,out obj);
      uint pid;((Control)obj).GetProcessId(out pid);
      if(Array.IndexOf(ids,(int)pid)>=0){
        float value;((Meter)obj).GetPeakValue(out value);max=Math.Max(value,max);
      }
      Marshal.ReleaseComObject(obj);
    }
    Marshal.ReleaseComObject(list);
    return max;
  }
}
}
"@
$OutputMeter = [OrionAudio.Output]::new()
$End = [DateTime]::UtcNow.AddSeconds($Seconds)
$Sound = $false
$Peak = 0
while ([DateTime]::UtcNow -lt $End) {
    if (Test-Path -LiteralPath '.qa/qa-pids.txt') {
        $Ids = [int[]] (Get-Content -LiteralPath '.qa/qa-pids.txt')
        if ($Ids.Count -gt 0) { $Value = $OutputMeter.Peak($Ids) }
    } else { $Value = 0 }
    $Peak = [Math]::Max([double]$Value,[double]$Peak)
    if ($Value -gt 0.0001) {
        if (-not $Sound) { Write-Output ("{0} output" -f [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()) }
        $Sound = $true
        $Last = [DateTime]::UtcNow
    } elseif ($Sound -and ([DateTime]::UtcNow - $Last).TotalMilliseconds -gt 300) {
        $Sound = $false
        Write-Output ("{0} quiet, peak {1:N5}" -f [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds(),$Peak)
        $Peak = 0
    }
    Start-Sleep -Milliseconds 35
}
Write-Output ("Peak {0:N5}" -f $Peak)
