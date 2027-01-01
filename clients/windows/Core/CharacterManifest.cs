using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace PersonalAssistant.Core.Character;

public enum CharacterState
{
    Idle,
    Listening,
    HearingUser,
    Thinking,
    Typing,
    Speaking,
    Happy,
    Concerned,
    Surprised,
    Success,
    Error,
    Offline,
    Sleep,
}

public static class CharacterStateNames
{
    private static readonly Dictionary<CharacterState, string> WireNames = new()
    {
        [CharacterState.Idle] = "idle",
        [CharacterState.Listening] = "listening",
        [CharacterState.HearingUser] = "hearing_user",
        [CharacterState.Thinking] = "thinking",
        [CharacterState.Typing] = "typing",
        [CharacterState.Speaking] = "speaking",
        [CharacterState.Happy] = "happy",
        [CharacterState.Concerned] = "concerned",
        [CharacterState.Surprised] = "surprised",
        [CharacterState.Success] = "success",
        [CharacterState.Error] = "error",
        [CharacterState.Offline] = "offline",
        [CharacterState.Sleep] = "sleep",
    };

    public static string WireName(CharacterState state) => WireNames[state];

    public static bool TryParse(string? value, out CharacterState state)
    {
        foreach (var pair in WireNames)
        {
            if (string.Equals(pair.Value, value, StringComparison.OrdinalIgnoreCase))
            {
                state = pair.Key;
                return true;
            }
        }

        state = CharacterState.Idle;
        return false;
    }

    public static IReadOnlyList<string> AllWireNames => WireNames.Values.ToList();

    public static string LabelFa(CharacterState state) => state switch
    {
        CharacterState.Idle => "آرام",
        CharacterState.Listening => "گوش می‌دهم",
        CharacterState.HearingUser => "می‌شنوم",
        CharacterState.Thinking => "در حال فکر",
        CharacterState.Typing => "در حال نوشتن",
        CharacterState.Speaking => "در حال صحبت",
        CharacterState.Happy => "خوشحال",
        CharacterState.Concerned => "متفکر و نگران",
        CharacterState.Surprised => "شگفت‌زده",
        CharacterState.Success => "انجام شد",
        CharacterState.Error => "خطا",
        CharacterState.Offline => "آفلاین",
        CharacterState.Sleep => "خواب",
        _ => state.ToString(),
    };
}

public sealed class CharacterManifest
{
    public int SchemaVersion { get; set; } = 1;
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Version { get; set; } = "1.0.0";
    public string Author { get; set; } = string.Empty;
    public string License { get; set; } = string.Empty;
    public int FrameWidth { get; set; } = 256;
    public int FrameHeight { get; set; } = 256;
    public bool SupportsAmplitude { get; set; } = true;

    /// <summary>Procedural packs are drawn by the app and contain no frame files.</summary>
    public bool Procedural { get; set; }

    public Dictionary<string, CharacterStateDefinition> States { get; set; } = new(StringComparer.OrdinalIgnoreCase);

    [JsonIgnore]
    public int TotalFrames => States.Values.Sum(state => state.Frames.Count);
}

public sealed class CharacterStateDefinition
{
    public List<CharacterFrame> Frames { get; set; } = new();
    public bool Loop { get; set; } = true;
    public int Fps { get; set; } = 12;
}

public sealed class CharacterFrame
{
    public string File { get; set; } = string.Empty;
    public int DurationMs { get; set; } = 80;
}

public sealed class CharacterManifestValidation
{
    public CharacterManifestValidation(
        IReadOnlyList<string> errors,
        IReadOnlyList<string> warnings,
        IReadOnlyDictionary<CharacterState, CharacterStateDefinition> states)
    {
        Errors = errors;
        Warnings = warnings;
        States = states;
    }

    public IReadOnlyList<string> Errors { get; }
    public IReadOnlyList<string> Warnings { get; }
    public IReadOnlyDictionary<CharacterState, CharacterStateDefinition> States { get; }
    public bool IsValid => Errors.Count == 0;
}

public static partial class CharacterManifestValidator
{
    public const int MaxManifestBytes = 64 * 1024;
    public const int MaxFramesPerState = 240;
    public const int MaxTotalFrames = 1000;

    [GeneratedRegex(@"^[a-z0-9][a-z0-9._-]{1,63}$", RegexOptions.CultureInvariant)]
    private static partial Regex PackId();

    [GeneratedRegex(@"^\d+\.\d+\.\d+(?:-[A-Za-z0-9.]+)?$", RegexOptions.CultureInvariant)]
    private static partial Regex Version();

    [GeneratedRegex(@"^[^\\/:*?""<>|\u0000-\u001F]+$", RegexOptions.CultureInvariant)]
    private static partial Regex SafeComponent();

    private static readonly CharacterState[] RequiredStates =
    [
        CharacterState.Idle,
        CharacterState.Listening,
        CharacterState.Thinking,
        CharacterState.Speaking,
    ];

    public static CharacterManifest? TryLoad(string json, out string? error)
    {
        error = null;
        if (string.IsNullOrWhiteSpace(json))
        {
            error = "فایل manifest.json خالی است.";
            return null;
        }

        if (System.Text.Encoding.UTF8.GetByteCount(json) > MaxManifestBytes)
        {
            error = "فایل manifest.json از حد ۶۴ کیلوبایت بزرگ‌تر است.";
            return null;
        }

        try
        {
            var manifest = JsonSerializer.Deserialize<CharacterManifest>(json, CharacterManifestJson.Options);
            if (manifest is null)
            {
                error = "فایل manifest.json قابل خواندن نیست.";
            }

            return manifest;
        }
        catch (JsonException ex)
        {
            error = $"ساختار manifest.json معتبر نیست: {ex.Message}";
            return null;
        }
    }

    public static CharacterManifestValidation Validate(CharacterManifest? manifest, Func<string, bool>? fileExists = null)
    {
        var errors = new List<string>();
        var warnings = new List<string>();
        var states = new Dictionary<CharacterState, CharacterStateDefinition>();
        if (manifest is null)
        {
            errors.Add("manifest.json خالی است.");
            return new CharacterManifestValidation(errors, warnings, states);
        }

        if (manifest.SchemaVersion != 1)
        {
            errors.Add("نسخهٔ schema باید ۱ باشد.");
        }

        if (!PackId().IsMatch(manifest.Id ?? string.Empty))
        {
            errors.Add("شناسهٔ بسته باید با حرف کوچک یا رقم شروع شود و فقط a-z، 0-9، نقطه، خط تیره و زیرخط داشته باشد.");
        }

        if (!Version().IsMatch(manifest.Version ?? string.Empty))
        {
            errors.Add("نسخه باید قالب 1.2.3 داشته باشد.");
        }

        if (string.IsNullOrWhiteSpace(manifest.Name) || manifest.Name.Length > 80)
        {
            errors.Add("نام بسته باید بین ۱ و ۸۰ نویسه باشد.");
        }

        if ((manifest.Author?.Length ?? 0) > 80 || (manifest.License?.Length ?? 0) > 80)
        {
            errors.Add("نام سازنده یا مجوز بیش از حد طولانی است.");
        }

        if (manifest.FrameWidth is < 16 or > 1024 || manifest.FrameHeight is < 16 or > 1024)
        {
            errors.Add("ابعاد فریم باید بین ۱۶ و ۱۰۲۴ پیکسل باشد.");
        }

        if (manifest.FrameWidth > 512 || manifest.FrameHeight > 512)
        {
            warnings.Add("ابعاد فریم بزرگ است و ممکن است مصرف حافظه را بالا ببرد.");
        }

        if (manifest.States is null || manifest.States.Count == 0)
        {
            errors.Add("بسته هیچ حالتی ندارد.");
            return new CharacterManifestValidation(errors, warnings, states);
        }

        foreach (var key in manifest.States.Keys)
        {
            if (!CharacterStateNames.TryParse(key, out _))
            {
                errors.Add($"حالت ناشناخته «{key}» در manifest وجود دارد.");
            }
        }

        foreach (var required in RequiredStates)
        {
            var wire = CharacterStateNames.WireName(required);
            if (!manifest.States.Keys.Any(key => string.Equals(key, wire, StringComparison.OrdinalIgnoreCase)))
            {
                errors.Add($"حالت ضروری «{wire}» در manifest وجود ندارد.");
            }
        }

        foreach (var state in Enum.GetValues<CharacterState>())
        {
            var wire = CharacterStateNames.WireName(state);
            var key = manifest.States.Keys.FirstOrDefault(candidate =>
                string.Equals(candidate, wire, StringComparison.OrdinalIgnoreCase));
            if (key is null)
            {
                if (!RequiredStates.Contains(state))
                {
                    warnings.Add($"حالت اختیاری «{wire}» تعریف نشده و از حالت آرام استفاده می‌کند.");
                }

                continue;
            }

            var definition = manifest.States[key] ?? new CharacterStateDefinition();
            if (definition.Fps is < 1 or > 60)
            {
                errors.Add($"fps حالت «{wire}» باید بین ۱ و ۶۰ باشد.");
            }

            if (!manifest.Procedural && definition.Frames.Count == 0)
            {
                errors.Add($"حالت «{wire}» هیچ فریمی ندارد.");
            }

            if (definition.Frames.Count > MaxFramesPerState)
            {
                errors.Add($"حالت «{wire}» بیش از {MaxFramesPerState} فریم دارد.");
            }

            foreach (var frame in definition.Frames)
            {
                var relative = frame.File?.Trim() ?? string.Empty;
                if (!IsSafeRelativePath(relative, out var pathError))
                {
                    errors.Add($"فریم حالت «{wire}»: {pathError}");
                    continue;
                }

                if (!relative.EndsWith(".png", StringComparison.OrdinalIgnoreCase) &&
                    !relative.EndsWith(".gif", StringComparison.OrdinalIgnoreCase))
                {
                    errors.Add($"فریم «{relative}» باید PNG یا GIF باشد.");
                }

                if (frame.DurationMs is < 20 or > 5000)
                {
                    errors.Add($"مدت نمایش فریم «{relative}» باید بین ۲۰ تا ۵۰۰۰ میلی‌ثانیه باشد.");
                }

                if (fileExists is not null && !fileExists(relative))
                {
                    errors.Add($"فایل فریم «{relative}» در بسته پیدا نشد.");
                }
            }

            states[state] = definition;
        }

        if (manifest.TotalFrames > MaxTotalFrames)
        {
            errors.Add($"تعداد کل فریم‌ها بیش از {MaxTotalFrames} است.");
        }

        return new CharacterManifestValidation(errors, warnings, states);
    }

    public static bool IsSafeRelativePath(string relativePath, out string error)
    {
        error = string.Empty;
        if (string.IsNullOrWhiteSpace(relativePath))
        {
            error = "مسیر فریم خالی است.";
            return false;
        }

        if (relativePath.Length > 160 || Path.IsPathRooted(relativePath) || relativePath.Contains(':'))
        {
            error = "مسیر فریم مطلق یا بیش از حد طولانی است.";
            return false;
        }

        var parts = relativePath.Replace('\\', '/').Split('/');
        if (parts.Length > 8)
        {
            error = "عمق مسیر فریم بیش از حد مجاز است.";
            return false;
        }

        foreach (var part in parts)
        {
            if (part is "." or ".." || part.Length == 0 || !SafeComponent().IsMatch(part) ||
                part.EndsWith(' ') || part.EndsWith('.'))
            {
                error = "مسیر فریم شامل بخش ناامن است.";
                return false;
            }
        }

        return true;
    }
}

public static class CharacterManifestJson
{
    public static JsonSerializerOptions Options { get; } = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        ReadCommentHandling = JsonCommentHandling.Skip,
        AllowTrailingCommas = true,
        WriteIndented = true,
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.SnakeCaseLower) },
    };
}
