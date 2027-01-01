using PersonalAssistant.Core.Settings;

namespace PersonalAssistant.Core;

public sealed record ScreenRect(string DeviceName, double Left, double Top, double Width, double Height)
{
    public double Right => Left + Width;
    public double Bottom => Top + Height;
    public double CenterX => Left + (Width / 2);
    public double CenterY => Top + (Height / 2);

    public bool Contains(double x, double y) =>
        x >= Left && x <= Right && y >= Top && y <= Bottom;

    public double DistanceTo(double x, double y)
    {
        var dx = x - CenterX;
        var dy = y - CenterY;
        return (dx * dx) + (dy * dy);
    }
}

public sealed record WindowPlacement(
    double Left,
    double Top,
    double Width,
    double Height,
    string MonitorDeviceName,
    bool WasClamped);

/// <summary>
/// Chooses a monitor and clamps the window fully inside its work area. Coordinates are DIPs;
/// the WPF host converts each monitor's physical work area with its own DPI.
/// </summary>
public static class WindowPlacementPlanner
{
    public const double DefaultMargin = 12;

    public static WindowPlacement Plan(
        IReadOnlyList<ScreenRect> screens,
        double windowWidth,
        double windowHeight,
        DockSide dock,
        double? savedLeft = null,
        double? savedTop = null,
        string? savedMonitor = null,
        double margin = DefaultMargin)
    {
        if (screens is null || screens.Count == 0)
        {
            return new WindowPlacement(0, 0, Math.Max(1, windowWidth), Math.Max(1, windowHeight), string.Empty, false);
        }

        var width = Math.Max(1, windowWidth);
        var height = Math.Max(1, windowHeight);
        var monitor = SelectMonitor(screens, savedLeft, savedTop, savedMonitor);
        width = Math.Min(width, Math.Max(1, monitor.Width - (margin * 2)));
        height = Math.Min(height, Math.Max(1, monitor.Height - (margin * 2)));

        double left;
        double top;
        if (savedLeft is not null && savedTop is not null)
        {
            left = savedLeft.Value;
            top = savedTop.Value;
        }
        else
        {
            left = dock == DockSide.Left
                ? monitor.Left + margin
                : monitor.Right - width - margin;
            top = monitor.Top + margin;
        }

        var minLeft = monitor.Left + margin;
        var minTop = monitor.Top + margin;
        var maxLeft = Math.Max(minLeft, monitor.Right - width - margin);
        var maxTop = Math.Max(minTop, monitor.Bottom - height - margin);
        var clampedLeft = Math.Clamp(left, minLeft, maxLeft);
        var clampedTop = Math.Clamp(top, minTop, maxTop);
        var wasClamped = Math.Abs(clampedLeft - left) > 0.01 || Math.Abs(clampedTop - top) > 0.01;

        return new WindowPlacement(clampedLeft, clampedTop, width, height, monitor.DeviceName, wasClamped);
    }

    public static ScreenRect SelectMonitor(
        IReadOnlyList<ScreenRect> screens,
        double? savedLeft,
        double? savedTop,
        string? savedMonitor)
    {
        if (savedLeft is not null && savedTop is not null)
        {
            var pointX = savedLeft.Value + 1;
            var pointY = savedTop.Value + 1;
            var containing = screens.FirstOrDefault(screen => screen.Contains(pointX, pointY));
            if (containing is not null)
            {
                return containing;
            }
        }

        if (!string.IsNullOrWhiteSpace(savedMonitor))
        {
            var named = screens.FirstOrDefault(screen =>
                string.Equals(screen.DeviceName, savedMonitor, StringComparison.OrdinalIgnoreCase));
            if (named is not null)
            {
                return named;
            }
        }

        if (savedLeft is not null && savedTop is not null)
        {
            return screens
                .OrderBy(screen => screen.DistanceTo(savedLeft.Value, savedTop.Value))
                .First();
        }

        return screens[0];
    }

    public static bool IsFullyVisible(WindowPlacement placement, IReadOnlyList<ScreenRect> screens) =>
        screens.Any(screen =>
            placement.Left >= screen.Left &&
            placement.Top >= screen.Top &&
            placement.Left + placement.Width <= screen.Right &&
            placement.Top + placement.Height <= screen.Bottom);
}
