using System;
using System.Globalization;

namespace PersonalAssistant.Core;

public static class DictationDraft
{
    public static bool IsPersian(CultureInfo culture) =>
        string.Equals(culture.TwoLetterISOLanguageName,"fa",StringComparison.OrdinalIgnoreCase);

    public static string? Append(string draft,string? speech,int limit)
    {
        if(string.IsNullOrWhiteSpace(speech))return null;
        string combined = draft.Length==0 ? speech.Trim() : draft.TrimEnd()+" "+speech.Trim();
        return combined.Length<=limit ? combined : null;
    }

    public static bool MayListen(long now,long leaseEnd,long elapsedMs,long sessionEnd) =>
        now<leaseEnd && now<sessionEnd && elapsedMs>=0 && elapsedMs<25000;
}
