using System.Security.Cryptography;
using System.Text;

namespace PersonalAssistant.Core.Security;

public interface ITextProtector
{
    string Protect(string plaintext);
    string Unprotect(string protectedText);
    bool IsProtected(string value);
}

public sealed class TextProtectionException : Exception
{
    public TextProtectionException(string message, Exception? inner = null) : base(message, inner)
    {
    }
}

/// <summary>
/// AES-256-GCM value encryption. The key is generated once and protected with DPAPI CurrentUser
/// by the Windows host; the core library never reads it from source, JSON, or logs.
/// Format: <c>aesgcm1:</c> + base64(nonce[12] || tag[16] || ciphertext).
/// </summary>
public sealed class AesGcmTextProtector : ITextProtector
{
    public const string Prefix = "aesgcm1:";
    private const int NonceBytes = 12;
    private const int TagBytes = 16;
    private readonly byte[] _key;

    public AesGcmTextProtector(ReadOnlySpan<byte> key)
    {
        if (key.Length != 32)
        {
            throw new ArgumentException("AES-GCM key must be 32 bytes.", nameof(key));
        }

        _key = key.ToArray();
    }

    public static AesGcmTextProtector FromBase64(string keyBase64)
    {
        if (string.IsNullOrWhiteSpace(keyBase64))
        {
            throw new ArgumentException("Key is empty.", nameof(keyBase64));
        }

        return new AesGcmTextProtector(Convert.FromBase64String(keyBase64));
    }

    public static byte[] GenerateKey() => RandomNumberGenerator.GetBytes(32);

    public string Protect(string plaintext)
    {
        ArgumentNullException.ThrowIfNull(plaintext);
        var nonce = RandomNumberGenerator.GetBytes(NonceBytes);
        var plainBytes = Encoding.UTF8.GetBytes(plaintext);
        var cipher = new byte[plainBytes.Length];
        var tag = new byte[TagBytes];
        try
        {
            using var aes = new AesGcm(_key, TagBytes);
            aes.Encrypt(nonce, plainBytes, cipher, tag);
            var payload = new byte[NonceBytes + TagBytes + cipher.Length];
            Buffer.BlockCopy(nonce, 0, payload, 0, NonceBytes);
            Buffer.BlockCopy(tag, 0, payload, NonceBytes, TagBytes);
            Buffer.BlockCopy(cipher, 0, payload, NonceBytes + TagBytes, cipher.Length);
            return Prefix + Convert.ToBase64String(payload);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(plainBytes);
        }
    }

    public string Unprotect(string protectedText)
    {
        if (string.IsNullOrEmpty(protectedText) || !protectedText.StartsWith(Prefix, StringComparison.Ordinal))
        {
            throw new TextProtectionException("Protected value has an unknown format.");
        }

        byte[] payload;
        try
        {
            payload = Convert.FromBase64String(protectedText[Prefix.Length..]);
        }
        catch (FormatException ex)
        {
            throw new TextProtectionException("Protected value is not valid base64.", ex);
        }

        if (payload.Length < NonceBytes + TagBytes)
        {
            throw new TextProtectionException("Protected value is truncated.");
        }

        var nonce = payload.AsSpan(0, NonceBytes);
        var tag = payload.AsSpan(NonceBytes, TagBytes);
        var cipher = payload.AsSpan(NonceBytes + TagBytes);
        var plain = new byte[cipher.Length];
        try
        {
            using var aes = new AesGcm(_key, TagBytes);
            aes.Decrypt(nonce, cipher, tag, plain);
            return Encoding.UTF8.GetString(plain);
        }
        catch (CryptographicException ex)
        {
            throw new TextProtectionException("Protected value failed authentication.", ex);
        }
        finally
        {
            CryptographicOperations.ZeroMemory(plain);
        }
    }

    public bool IsProtected(string value) => value.StartsWith(Prefix, StringComparison.Ordinal);
}
