using System.Data;
using System.Globalization;
using System.Text.RegularExpressions;
using Microsoft.EntityFrameworkCore;
using Npgsql;

namespace CampusFood.Api.Data;

/// <summary>
/// Reads the database's views (vw_stalls, vw_customer_orders, the report views...)
/// through EF Core's connection. Values are always sent as parameters ($1, $2...),
/// never pasted into the SQL text. Each row comes back as column name -> value,
/// with dates as "2026-12-18", timestamps as "2026-12-18T12:30:00" (Manila time,
/// like the database) and menu photo paths turned into URLs.
/// </summary>
public static partial class Sql
{
    /// <summary>wwwroot on disk, to check that a library photo exists (set at startup).</summary>
    public static string WebRoot { get; set; } = "";

    public static async Task<List<Dictionary<string, object?>>> QueryAsync(
        this CampusFoodContext db, string sql, params object?[] args)
    {
        var conn = (NpgsqlConnection)db.Database.GetDbConnection();
        var opened = conn.State != ConnectionState.Open;
        if (opened)
        {
            await conn.OpenAsync();
        }
        try
        {
            await using var cmd = new NpgsqlCommand(sql, conn);
            foreach (var a in args)
            {
                cmd.Parameters.Add(new NpgsqlParameter { Value = a ?? DBNull.Value });
            }
            await using var reader = await cmd.ExecuteReaderAsync();
            var rows = new List<Dictionary<string, object?>>();
            while (await reader.ReadAsync())
            {
                var row = new Dictionary<string, object?>(reader.FieldCount);
                for (var i = 0; i < reader.FieldCount; i++)
                {
                    var name = reader.GetName(i);
                    var value = reader.IsDBNull(i) ? null : Convert(reader.GetDataTypeName(i), reader.GetValue(i));
                    row[name] = name == "image_path" ? PhotoUrl(value as string) : value;
                }
                rows.Add(row);
            }
            return rows;
        }
        finally
        {
            if (opened)
            {
                await conn.CloseAsync();
            }
        }
    }

    public static async Task<Dictionary<string, object?>?> RowAsync(this CampusFoodContext db, string sql, params object?[] args) =>
        (await db.QueryAsync(sql, args)).FirstOrDefault();

    public static async Task<T> ValueAsync<T>(this CampusFoodContext db, string sql, params object?[] args)
    {
        var row = await db.RowAsync(sql, args);
        var v = row?.Values.FirstOrDefault();
        return v is null ? default! : (T)System.Convert.ChangeType(v, typeof(T), CultureInfo.InvariantCulture);
    }

    private static object Convert(string type, object value) => value switch
    {
        DateTime d when type == "date" => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        DateTime d => d.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture),
        DateOnly d => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture),
        TimeSpan t => t.ToString(@"hh\:mm\:ss", CultureInfo.InvariantCulture),
        TimeOnly t => t.ToString("HH:mm:ss", CultureInfo.InvariantCulture),
        _ => value,
    };

    /// <summary>
    /// The views give a menu picture as a file of the photo library
    /// ("uploads/menu/tapsilog.jpg") or, for a photo the stall uploaded,
    /// "photo.php?item=12&amp;v=1734500000". The second is served by GET /api/menu/{id}/photo.
    /// </summary>
    public static string? PhotoUrl(string? path)
    {
        if (string.IsNullOrEmpty(path))
        {
            return null;
        }
        var m = UploadedPhoto().Match(path);
        if (m.Success)
        {
            return $"/api/menu/{m.Groups[1].Value}/photo?v={m.Groups[2].Value}";
        }
        if (path.Contains("..") || !LibraryFile().IsMatch(path))
        {
            return null;
        }
        return File.Exists(Path.Combine(WebRoot, path)) ? "/" + path : null;
    }

    /// <summary>The food photo library: "uploads/menu/x.jpg" -> "X" (for the stall's picture picker).</summary>
    public static List<object> PhotoLibrary()
    {
        var dir = Path.Combine(WebRoot, "uploads", "menu");
        if (!Directory.Exists(dir))
        {
            return [];
        }
        return Directory.GetFiles(dir)
            .Select(Path.GetFileName)
            .Where(n => n is not null && LibraryName().IsMatch(n))
            .Order(StringComparer.Ordinal)
            .Select(n => (object)new
            {
                path = "uploads/menu/" + n,
                url = "/uploads/menu/" + n,
                label = CultureInfo.InvariantCulture.TextInfo.ToTitleCase(Path.GetFileNameWithoutExtension(n!).Replace('-', ' ')),
            })
            .ToList();
    }

    public static bool IsLibraryPath(string path) =>
        LibraryFile().IsMatch(path) && File.Exists(Path.Combine(WebRoot, path));

    [GeneratedRegex(@"^photo\.php\?item=(\d+)&v=(\d+)$")]
    private static partial Regex UploadedPhoto();

    [GeneratedRegex(@"^uploads/menu/[a-z0-9-]{1,60}\.(jpg|png|webp)$")]
    private static partial Regex LibraryFile();

    [GeneratedRegex(@"^[a-z0-9-]{1,60}\.(jpg|png|webp)$")]
    private static partial Regex LibraryName();
}
