using System.Text;
using Microsoft.AspNetCore.Mvc;

namespace CampusFood.Api.Infrastructure;

/// <summary>An image sent by the browser as base64 text (menu photo, GCash QR, payment screenshot).</summary>
public sealed record ImageUpload(string? Data);

public static class Uploads
{
    /// <summary>
    /// Checks the image by its content (not its name): a real JPG, PNG or WebP of
    /// at most maxBytes. Returns (mime type, base64) for the database procedure,
    /// or an error message. what names the image in messages ("photo", "QR code").
    /// </summary>
    public static (string? Mime, string? Base64, string? Error) Read(string? base64, int maxBytes, string what)
    {
        var mb = (int)Math.Round(maxBytes / 1048576.0);
        if (string.IsNullOrWhiteSpace(base64))
        {
            return (null, null, $"Choose a {what} image to upload.");
        }
        var comma = base64.IndexOf(',');
        if (base64.StartsWith("data:") && comma > 0)
        {
            base64 = base64[(comma + 1)..];   // "data:image/png;base64,...." from FileReader
        }
        byte[] bytes;
        try
        {
            bytes = Convert.FromBase64String(base64);
        }
        catch (FormatException)
        {
            return (null, null, $"The {what} could not be read.");
        }
        if (bytes.Length > maxBytes)
        {
            return (null, null, $"The {what} is too large (up to {mb} MB).");
        }
        var mime = Sniff(bytes);
        return mime is null
            ? (null, null, $"The {what} must be a JPG, PNG or WebP image.")
            : (mime, Convert.ToBase64String(bytes), null);
    }

    private static string? Sniff(byte[] b)
    {
        if (b.Length >= 3 && b[0] == 0xFF && b[1] == 0xD8 && b[2] == 0xFF)
        {
            return "image/jpeg";
        }
        if (b.Length >= 8 && b[0] == 0x89 && b[1] == 0x50 && b[2] == 0x4E && b[3] == 0x47)
        {
            return "image/png";
        }
        if (b.Length >= 12 && Encoding.ASCII.GetString(b, 0, 4) == "RIFF" && Encoding.ASCII.GetString(b, 8, 4) == "WEBP")
        {
            return "image/webp";
        }
        return null;
    }
}

public static class Csv
{
    /// <summary>
    /// Rows as a CSV download (opens in Excel). A UTF-8 BOM makes Excel show ₱ and ñ;
    /// text starting with = + - @ gets a ' in front so a spreadsheet does not run it as a formula.
    /// </summary>
    public static FileContentResult File(string fileName, string[] columns, IEnumerable<Dictionary<string, object?>> rows)
    {
        var sb = new StringBuilder();
        sb.AppendLine(string.Join(',', columns.Select(Quote)));
        foreach (var row in rows)
        {
            sb.AppendLine(string.Join(',', columns.Select(c =>
            {
                var v = row.TryGetValue(c, out var o) && o is not null
                    ? Convert.ToString(o, System.Globalization.CultureInfo.InvariantCulture) ?? ""
                    : "";
                if (v.Length > 0 && "=+-@".Contains(v[0]) && !decimal.TryParse(v, out _))
                {
                    v = "'" + v;
                }
                return Quote(v);
            })));
        }
        var bytes = Encoding.UTF8.GetPreamble().Concat(Encoding.UTF8.GetBytes(sb.ToString())).ToArray();
        return new FileContentResult(bytes, "text/csv; charset=utf-8") { FileDownloadName = fileName };
    }

    private static string Quote(string v) =>
        v.IndexOfAny([',', '"', '\n', '\r']) >= 0 ? "\"" + v.Replace("\"", "\"\"") + "\"" : v;
}
