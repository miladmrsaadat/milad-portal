using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using PersonalAssistant.Core.Security;

namespace PersonalAssistant.Companion.Services;

/// <summary>
/// DPAPI (CurrentUser) wrapper. Used to protect the local AES-GCM memory key; ciphertext is tied to
/// the Windows user profile and cannot be decrypted by another user or on another machine.
/// </summary>
public static class DpapiProtector
{
    public const string Prefix = "dpapi1:";
    private const uint CryptProtectUiForbidden = 0x1;

    public static string ProtectString(string value)
    {
        if (string.IsNullOrEmpty(value))
        {
            throw new ArgumentException("Value is empty.", nameof(value));
        }

        return ProtectBytes(Encoding.UTF8.GetBytes(value));
    }

    public static string UnprotectString(string protectedValue)
    {
        var bytes = UnprotectBytes(protectedValue);
        try
        {
            return Encoding.UTF8.GetString(bytes);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(bytes);
        }
    }

    public static string ProtectBytes(ReadOnlySpan<byte> bytes)
    {
        if (!OperatingSystem.IsWindows())
        {
            throw new PlatformNotSupportedException("DPAPI is only available on Windows.");
        }

        if (bytes.Length == 0)
        {
            throw new ArgumentException("Value is empty.", nameof(bytes));
        }

        var input = Marshal.AllocHGlobal(bytes.Length);
        try
        {
            Marshal.Copy(bytes.ToArray(), 0, input, bytes.Length);
            var inputBlob = new DataBlob { CbData = bytes.Length, PbData = input };
            if (!CryptProtectData(ref inputBlob, "PersonalAssistantCompanion", IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, CryptProtectUiForbidden, out var outputBlob))
            {
                throw new Win32Exception(Marshal.GetLastWin32Error(), "رمزنگاری DPAPI ممکن نشد.");
            }

            try
            {
                var output = new byte[outputBlob.CbData];
                Marshal.Copy(outputBlob.PbData, output, 0, output.Length);
                return Prefix + Convert.ToBase64String(output);
            }
            finally
            {
                if (outputBlob.PbData != IntPtr.Zero)
                {
                    ZeroMemory(outputBlob.PbData, outputBlob.CbData);
                    LocalFree(outputBlob.PbData);
                }
            }
        }
        finally
        {
            ZeroMemory(input, bytes.Length);
            Marshal.FreeHGlobal(input);
        }
    }

    public static byte[] UnprotectBytes(string protectedValue)
    {
        if (!OperatingSystem.IsWindows())
        {
            throw new PlatformNotSupportedException("DPAPI is only available on Windows.");
        }

        if (string.IsNullOrWhiteSpace(protectedValue) ||
            !protectedValue.StartsWith(Prefix, StringComparison.Ordinal))
        {
            throw new TextProtectionException("قالب دادهٔ DPAPI معتبر نیست.");
        }

        byte[] bytes;
        try
        {
            bytes = Convert.FromBase64String(protectedValue[Prefix.Length..]);
        }
        catch (FormatException)
        {
            throw new TextProtectionException("دادهٔ DPAPI قابل خواندن نیست.");
        }

        var input = Marshal.AllocHGlobal(bytes.Length);
        try
        {
            Marshal.Copy(bytes, 0, input, bytes.Length);
            var inputBlob = new DataBlob { CbData = bytes.Length, PbData = input };
            if (!CryptUnprotectData(ref inputBlob, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, IntPtr.Zero, CryptProtectUiForbidden, out var outputBlob))
            {
                throw new TextProtectionException("رمزگشایی DPAPI ممکن نشد؛ این داده به کاربر ویندوز دیگری تعلق دارد.");
            }

            try
            {
                var output = new byte[outputBlob.CbData];
                Marshal.Copy(outputBlob.PbData, output, 0, output.Length);
                return output;
            }
            finally
            {
                if (outputBlob.PbData != IntPtr.Zero)
                {
                    ZeroMemory(outputBlob.PbData, outputBlob.CbData);
                    LocalFree(outputBlob.PbData);
                }
            }
        }
        finally
        {
            CryptographicOperations.ZeroMemory(bytes);
            ZeroMemory(input, bytes.Length);
            Marshal.FreeHGlobal(input);
        }
    }

    private static void ZeroMemory(IntPtr pointer, int length)
    {
        if (pointer != IntPtr.Zero && length > 0)
        {
            Marshal.Copy(new byte[length], 0, pointer, length);
        }
    }

    [StructLayout(LayoutKind.Sequential)]
    private struct DataBlob
    {
        public int CbData;
        public IntPtr PbData;
    }

    [DllImport("crypt32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CryptProtectData(
        ref DataBlob dataIn,
        string? dataDescription,
        IntPtr optionalEntropy,
        IntPtr reserved,
        IntPtr promptStruct,
        uint flags,
        out DataBlob dataOut);

    [DllImport("crypt32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool CryptUnprotectData(
        ref DataBlob dataIn,
        IntPtr dataDescription,
        IntPtr optionalEntropy,
        IntPtr reserved,
        IntPtr promptStruct,
        uint flags,
        out DataBlob dataOut);

    [DllImport("kernel32.dll")]
    private static extern IntPtr LocalFree(IntPtr memory);
}

/// <summary>Direct DPAPI text protector, available for small non-memory secrets if needed.</summary>
public sealed class DpapiTextProtector : ITextProtector
{
    public string Protect(string plaintext) => DpapiProtector.ProtectString(plaintext);

    public string Unprotect(string protectedText) => DpapiProtector.UnprotectString(protectedText);

    public bool IsProtected(string text) =>
        !string.IsNullOrWhiteSpace(text) && text.StartsWith(DpapiProtector.Prefix, StringComparison.Ordinal);
}

public sealed class LocalKeyStore
{
    private readonly string _path;

    public LocalKeyStore(string path)
    {
        _path = path;
    }

    public string KeyPath => _path;

    public byte[] GetOrCreateKey()
    {
        if (File.Exists(_path))
        {
            var protectedValue = File.ReadAllText(_path).Trim();
            var key = DpapiProtector.UnprotectBytes(protectedValue);
            if (key.Length != 32)
            {
                CryptographicOperations.ZeroMemory(key);
                throw new TextProtectionException("کلید حافظهٔ محلی طول معتبر ندارد.");
            }

            return key;
        }

        var newKey = RandomNumberGenerator.GetBytes(32);
        try
        {
            var protectedValue = DpapiProtector.ProtectBytes(newKey);
            var directory = Path.GetDirectoryName(_path);
            if (!string.IsNullOrEmpty(directory))
            {
                Directory.CreateDirectory(directory);
            }

            var temp = _path + ".tmp";
            File.WriteAllText(temp, protectedValue);
            File.Move(temp, _path, overwrite: false);
            return newKey;
        }
        catch
        {
            CryptographicOperations.ZeroMemory(newKey);
            throw;
        }
    }
}
