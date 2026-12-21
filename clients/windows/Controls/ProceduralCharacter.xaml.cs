using Color = System.Windows.Media.Color;
using System.IO;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Media;
using System.Windows.Media.Animation;
using System.Windows.Media.Imaging;
using System.Windows.Threading;
using PersonalAssistant.Core.Character;

namespace PersonalAssistant.Companion.Controls;

public partial class ProceduralCharacter : System.Windows.Controls.UserControl
{
    public static readonly DependencyProperty StateProperty = DependencyProperty.Register(
        nameof(State), typeof(CharacterState), typeof(ProceduralCharacter),
        new PropertyMetadata(CharacterState.Idle, OnStateChanged));

    public static readonly DependencyProperty AmplitudeProperty = DependencyProperty.Register(
        nameof(Amplitude), typeof(double), typeof(ProceduralCharacter),
        new PropertyMetadata(0.0, OnAmplitudeChanged));

    public static readonly DependencyProperty ReduceMotionProperty = DependencyProperty.Register(
        nameof(ReduceMotion), typeof(bool), typeof(ProceduralCharacter),
        new PropertyMetadata(false, OnReduceMotionChanged));

    public static readonly DependencyProperty CharacterScaleProperty = DependencyProperty.Register(
        nameof(CharacterScale), typeof(double), typeof(ProceduralCharacter),
        new PropertyMetadata(1.0, OnCharacterScaleChanged));

    public static readonly DependencyProperty CharacterOpacityProperty = DependencyProperty.Register(
        nameof(CharacterOpacity), typeof(double), typeof(ProceduralCharacter),
        new PropertyMetadata(1.0, OnCharacterOpacityChanged));

    private readonly DispatcherTimer _animationTimer;
    private readonly DispatcherTimer _blinkTimer;
    private readonly Random _random = new();
    private double _breathPhase;
    private double _blinkElapsedMs;
    private int _nextBlinkMs = 3800;
    private CharacterManifest? _manifest;
    private string? _packDirectory;
    private List<CharacterFrame> _frames = new();
    private int _frameIndex;
    private readonly DispatcherTimer _frameTimer;

    public ProceduralCharacter()
    {
        InitializeComponent();
        _animationTimer = new DispatcherTimer(DispatcherPriority.Render) { Interval = TimeSpan.FromMilliseconds(33) };
        _animationTimer.Tick += OnAnimationTick;
        _blinkTimer = new DispatcherTimer(DispatcherPriority.Render) { Interval = TimeSpan.FromMilliseconds(40) };
        _blinkTimer.Tick += OnBlinkTick;
        _frameTimer = new DispatcherTimer(DispatcherPriority.Render) { Interval = TimeSpan.FromMilliseconds(80) };
        _frameTimer.Tick += OnFrameTick;
        Loaded += (_, _) => StartTimers();
        Unloaded += (_, _) => StopTimers();
        ApplyStateVisuals(CharacterState.Idle);
    }

    public CharacterState State
    {
        get => (CharacterState)GetValue(StateProperty);
        set => SetValue(StateProperty, value);
    }

    public double Amplitude
    {
        get => (double)GetValue(AmplitudeProperty);
        set => SetValue(AmplitudeProperty, value);
    }

    public bool ReduceMotion
    {
        get => (bool)GetValue(ReduceMotionProperty);
        set => SetValue(ReduceMotionProperty, value);
    }

    public double CharacterScale
    {
        get => (double)GetValue(CharacterScaleProperty);
        set => SetValue(CharacterScaleProperty, value);
    }

    public double CharacterOpacity
    {
        get => (double)GetValue(CharacterOpacityProperty);
        set => SetValue(CharacterOpacityProperty, value);
    }

    public void ApplyPack(CharacterManifest manifest, string? directory)
    {
        _manifest = manifest;
        _packDirectory = directory;
        _frames = new List<CharacterFrame>();
        _frameTimer.Stop();
        if (manifest.Procedural || string.IsNullOrWhiteSpace(directory))
        {
            PackImage.Visibility = Visibility.Collapsed;
            ProceduralRoot.Visibility = Visibility.Visible;
            return;
        }

        var wire = CharacterStateNames.WireName(State);
        var definition = manifest.States.TryGetValue(wire, out var exact)
            ? exact
            : manifest.States.TryGetValue("idle", out var idle) ? idle : null;
        _frames = definition?.Frames.ToList() ?? new List<CharacterFrame>();
        if (_frames.Count == 0)
        {
            PackImage.Visibility = Visibility.Collapsed;
            ProceduralRoot.Visibility = Visibility.Visible;
            return;
        }

        ProceduralRoot.Visibility = Visibility.Collapsed;
        PackImage.Visibility = Visibility.Visible;
        _frameIndex = 0;
        ShowFrame();
        _frameTimer.Interval = TimeSpan.FromMilliseconds(Math.Clamp(_frames[0].DurationMs, 20, 5000));
        if (!ReduceMotion && _frames.Count > 1)
        {
            _frameTimer.Start();
        }
    }

    private static void OnStateChanged(DependencyObject d, DependencyPropertyChangedEventArgs e)
    {
        if (d is ProceduralCharacter character)
        {
            character.ApplyStateVisuals((CharacterState)e.NewValue);
            if (character._manifest is not null)
            {
                character.ApplyPack(character._manifest, character._packDirectory);
            }
        }
    }

    private static void OnAmplitudeChanged(DependencyObject d, DependencyPropertyChangedEventArgs e)
    {
        if (d is ProceduralCharacter character)
        {
            character.ApplyMouth(character.State, (double)e.NewValue);
        }
    }

    private static void OnReduceMotionChanged(DependencyObject d, DependencyPropertyChangedEventArgs e)
    {
        if (d is ProceduralCharacter character)
        {
            if ((bool)e.NewValue)
            {
                character.StopTimers();
                character.ResetEyeScales();
            }
            else
            {
                character.StartTimers();
            }
        }
    }

    private static void OnCharacterScaleChanged(DependencyObject d, DependencyPropertyChangedEventArgs e)
    {
        if (d is ProceduralCharacter character)
        {
            var value = Math.Clamp((double)e.NewValue, 0.6, 1.8);
            character.Root.RenderTransform = new ScaleTransform(value, value);
        }
    }

    private static void OnCharacterOpacityChanged(DependencyObject d, DependencyPropertyChangedEventArgs e)
    {
        if (d is ProceduralCharacter character)
        {
            character.Root.Opacity = Math.Clamp((double)e.NewValue, 0.2, 1.0);
        }
    }

    private void StartTimers()
    {
        if (ReduceMotion)
        {
            return;
        }

        _animationTimer.Start();
        _blinkTimer.Start();
        if (_frames.Count > 1)
        {
            _frameTimer.Start();
        }
    }

    private void StopTimers()
    {
        _animationTimer.Stop();
        _blinkTimer.Stop();
        _frameTimer.Stop();
    }

    private void OnAnimationTick(object? sender, EventArgs e)
    {
        if (ReduceMotion)
        {
            return;
        }

        _breathPhase += 0.055;
        var breath = 1 + (Math.Sin(_breathPhase) * 0.012);
        BodyScale.ScaleX = breath;
        BodyScale.ScaleY = 1 + (Math.Sin(_breathPhase + 0.5) * 0.008);
        Glow.Opacity = 0.28 + (Amplitude * 0.45);
        if (State == CharacterState.Speaking)
        {
            ApplyMouth(State, Amplitude);
        }
    }

    private void OnBlinkTick(object? sender, EventArgs e)
    {
        if (ReduceMotion)
        {
            return;
        }

        _blinkElapsedMs += 40;
        if (State != CharacterState.Idle || _blinkElapsedMs < _nextBlinkMs)
        {
            return;
        }

        _blinkElapsedMs = 0;
        _nextBlinkMs = _random.Next(3000, 6500);
        var blink = new DoubleAnimation(1, 0.08, TimeSpan.FromMilliseconds(75))
        {
            AutoReverse = true,
            EasingFunction = new SineEase { EasingMode = EasingMode.EaseInOut },
        };
        LeftEyeScale.BeginAnimation(ScaleTransform.ScaleYProperty, blink);
        RightEyeScale.BeginAnimation(ScaleTransform.ScaleYProperty, blink);
    }

    private void OnFrameTick(object? sender, EventArgs e)
    {
        if (_frames.Count == 0)
        {
            return;
        }

        _frameIndex = (_frameIndex + 1) % _frames.Count;
        ShowFrame();
        _frameTimer.Interval = TimeSpan.FromMilliseconds(Math.Clamp(_frames[_frameIndex].DurationMs, 20, 5000));
    }

    private void ShowFrame()
    {
        if (_packDirectory is null || _frames.Count == 0)
        {
            return;
        }

        try
        {
            var relative = _frames[_frameIndex].File.Replace('/', Path.DirectorySeparatorChar);
            var path = Path.Combine(_packDirectory, relative);
            if (!File.Exists(path))
            {
                return;
            }

            var image = new BitmapImage();
            image.BeginInit();
            image.CacheOption = BitmapCacheOption.OnLoad;
            image.UriSource = new Uri(path, UriKind.Absolute);
            image.EndInit();
            image.Freeze();
            PackImage.Source = image;
        }
        catch (Exception)
        {
            PackImage.Visibility = Visibility.Collapsed;
            ProceduralRoot.Visibility = Visibility.Visible;
        }
    }

    private void ApplyStateVisuals(CharacterState state)
    {
        var gold = new SolidColorBrush(Color.FromRgb(0xF1, 0xD9, 0x95));
        var mutedGold = new SolidColorBrush(Color.FromRgb(0xD6, 0xB7, 0x6C));
        LeftPupil.Fill = gold;
        RightPupil.Fill = gold;
        BlushLeft.Opacity = 0;
        BlushRight.Opacity = 0;
        LeftEyeScale.ScaleY = 1;
        RightEyeScale.ScaleY = 1;
        BrowLeft.Data = Geometry.Parse("M 2,12 Q 14,4 28,10");
        BrowRight.Data = Geometry.Parse("M 2,10 Q 16,4 28,12");

        switch (state)
        {
            case CharacterState.Listening:
                Mouth.Data = Geometry.Parse("M 14,10 Q 24,16 34,10");
                Glow.Fill = GlowBrush(Color.FromRgb(0x8F, 0xD6, 0xA8));
                break;
            case CharacterState.HearingUser:
                Mouth.Data = Geometry.Parse("M 16,10 Q 24,14 32,10");
                LeftPupil.Width = 11;
                RightPupil.Width = 11;
                break;
            case CharacterState.Thinking:
                Mouth.Data = Geometry.Parse("M 10,12 Q 24,7 38,12");
                BrowLeft.Data = Geometry.Parse("M 2,10 Q 14,12 28,6");
                break;
            case CharacterState.Typing:
                Mouth.Data = Geometry.Parse("M 14,11 Q 24,15 34,11");
                break;
            case CharacterState.Speaking:
                ApplyMouth(state, Amplitude);
                Glow.Fill = GlowBrush(Color.FromRgb(0xF1, 0xD9, 0x95));
                break;
            case CharacterState.Happy:
            case CharacterState.Success:
                Mouth.Data = Geometry.Parse("M 6,7 Q 24,24 42,7");
                BlushLeft.Opacity = 0.8;
                BlushRight.Opacity = 0.8;
                break;
            case CharacterState.Concerned:
                Mouth.Data = Geometry.Parse("M 12,15 Q 24,9 36,15");
                BrowLeft.Data = Geometry.Parse("M 2,8 Q 14,12 28,4");
                BrowRight.Data = Geometry.Parse("M 2,4 Q 16,12 28,8");
                break;
            case CharacterState.Surprised:
                Mouth.Data = Geometry.Parse("M 18,9 Q 24,18 30,9 Q 24,2 18,9");
                LeftEye.Width = 32;
                RightEye.Width = 32;
                LeftEye.Height = 34;
                RightEye.Height = 34;
                break;
            case CharacterState.Error:
                Mouth.Data = Geometry.Parse("M 12,15 Q 24,10 36,15");
                Glow.Fill = GlowBrush(Color.FromRgb(0xF0, 0x8A, 0x8A));
                break;
            case CharacterState.Offline:
                Mouth.Data = Geometry.Parse("M 14,12 Q 24,12 34,12");
                LeftPupil.Fill = new SolidColorBrush(Color.FromRgb(0x6E, 0x7A, 0x8C));
                RightPupil.Fill = new SolidColorBrush(Color.FromRgb(0x6E, 0x7A, 0x8C));
                Glow.Opacity = 0.08;
                break;
            case CharacterState.Sleep:
                Mouth.Data = Geometry.Parse("M 18,12 Q 24,14 30,12");
                LeftEyeScale.ScaleY = 0.18;
                RightEyeScale.ScaleY = 0.18;
                Glow.Opacity = 0.1;
                break;
            default:
                Mouth.Data = Geometry.Parse("M 16,10 Q 24,15 32,10");
                break;
        }

        if (state != CharacterState.Speaking)
        {
            Mouth.Stroke = mutedGold;
        }

        if (state is not (CharacterState.Surprised or CharacterState.HearingUser))
        {
            LeftEye.Width = 26;
            RightEye.Width = 26;
            LeftEye.Height = 30;
            RightEye.Height = 30;
            LeftPupil.Width = 9;
            RightPupil.Width = 9;
        }
    }

    private void ApplyMouth(CharacterState state, double amplitude)
    {
        if (state != CharacterState.Speaking)
        {
            return;
        }

        var open = 6 + (Math.Clamp(amplitude, 0, 1) * 18);
        Mouth.Data = Geometry.Parse($"M 8,{10 - (open / 2):0.#} Q 24,{10 + open:0.#} 40,{10 - (open / 2):0.#} Q 24,{10 + (open * 0.25):0.#} 8,{10 - (open / 2):0.#}");
        Mouth.Stroke = new SolidColorBrush(Color.FromRgb(0xF1, 0xD9, 0x95));
    }

    private static RadialGradientBrush GlowBrush(System.Windows.Media.Color color)
    {
        var brush = new RadialGradientBrush();
        brush.GradientStops.Add(new GradientStop(Color.FromArgb(0x66, color.R, color.G, color.B), 0));
        brush.GradientStops.Add(new GradientStop(Color.FromArgb(0, color.R, color.G, color.B), 1));
        return brush;
    }

    private void ResetEyeScales()
    {
        LeftEyeScale.BeginAnimation(ScaleTransform.ScaleYProperty, null);
        RightEyeScale.BeginAnimation(ScaleTransform.ScaleYProperty, null);
        LeftEyeScale.ScaleY = 1;
        RightEyeScale.ScaleY = 1;
        BodyScale.ScaleX = 1;
        BodyScale.ScaleY = 1;
    }
}
