using System.Drawing;
using System.Runtime.InteropServices;
using PersonalAssistant.Core;
using WinForms = System.Windows.Forms;

namespace PersonalAssistant.Companion.Services;

public sealed record MonitorInfo(string DeviceName, ScreenRect WorkArea, uint Dpi, bool IsPrimary);

/// <summary>
/// Converts each monitor's physical work area to DIPs using its effective DPI. WPF places windows in
/// the per-monitor virtual desktop; this keeps the window inside the selected work area. Mixed-DPI
/// virtual-screen layouts can still differ slightly from WPF's own mapping, so placement is clamped again
/// against the selected monitor after the window opens.
/// </summary>
public sealed class MonitorService
{
    private const uint MonitorDefaultToNearest = 2;
    private const int MdtEffectiveDpi = 0;

    public IReadOnlyList<ScreenRect> GetWorkAreas() =>
        GetMonitors().Select(monitor => monitor.WorkArea).ToList();

    public IReadOnlyList<MonitorInfo> GetMonitors()
    {
        var result = new List<MonitorInfo>();
        foreach (var screen in WinForms.Screen.AllScreens)
        {
            var bounds = screen.Bounds;
            var center = new Point(bounds.Left + (bounds.Width / 2), bounds.Top + (bounds.Height / 2));
            var dpi = GetDpiForPoint(center);
            var scale = 96.0 / dpi;
            var work = screen.WorkingArea;
            result.Add(new MonitorInfo(
                screen.DeviceName,
                new ScreenRect(
                    screen.DeviceName,
                    work.Left * scale,
                    work.Top * scale,
                    work.Width * scale,
                    work.Height * scale),
                dpi,
                screen.Primary));
        }

        return result;
    }

    public string PrimaryDeviceName =>
        WinForms.Screen.PrimaryScreen?.DeviceName ?? string.Empty;

    private static uint GetDpiForPoint(Point point)
    {
        try
        {
            var monitor = MonitorFromPoint(new NativePoint { X = point.X, Y = point.Y }, MonitorDefaultToNearest);
            if (monitor != IntPtr.Zero &&
                GetDpiForMonitor(monitor, MdtEffectiveDpi, out var dpiX, out _) == 0 &&
                dpiX is >= 72 and <= 480)
            {
                return dpiX;
            }
        }
        catch (Exception ex) when (ex is DllNotFoundException or EntryPointNotFoundException)
        {
        }

        return 96;
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct NativePoint
    {
        public int X;
        public int Y;
    }

    [DllImport("user32.dll")]
    private static extern IntPtr MonitorFromPoint(NativePoint point, uint flags);

    [DllImport("shcore.dll")]
    private static extern int GetDpiForMonitor(IntPtr monitor, int dpiType, out uint dpiX, out uint dpiY);
}
