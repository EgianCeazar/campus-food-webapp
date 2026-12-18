using System.ComponentModel.DataAnnotations;
using System.Globalization;
using System.Text.RegularExpressions;
using CampusFood.Api.Data;
using CampusFood.Api.Infrastructure;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CampusFood.Api.Controllers;

public sealed record PauseRequest([Range(0, 240)] int Minutes);
public sealed record OpenRequest(bool Open);
public sealed record LimitsRequest([Range(1, 240)] int PrepMinutes, [Range(0, 100)] int SlotCapacity);
public sealed record StallDetailsRequest(
    [Required(ErrorMessage = "Enter the location."), MaxLength(100)] string Location,
    [Required(ErrorMessage = "Enter the opening time.")] string OpensAt,
    [Required(ErrorMessage = "Enter the closing time.")] string ClosesAt,
    [Required(ErrorMessage = "Enter the GCash number."), MaxLength(20)] string GcashNumber,
    [Required(ErrorMessage = "Enter the name on the GCash account."), MaxLength(100)] string GcashName);
public sealed record StockRequest([Range(0, 999, ErrorMessage = "Servings left must be 0 to 999.")] int StockQty);
public sealed record VisibilityRequest(bool Show);
public sealed record PictureRequest(string? ImagePath);

/// <summary>
/// The stall owner's screens beyond the menu CRUD in VendorController: the live
/// queue, opening and pausing the stall, order history, sales reports, menu
/// photos and servings, and the stall's settings. Every change goes through a
/// stored procedure that checks the owner and writes the audit log.
/// </summary>
[ApiController]
[Route("api/vendor")]
[Authorize(Roles = "vendor")]
public sealed partial class StallOwnerController(CampusFoodContext db, IConfiguration config) : ControllerBase
{
    private int StallId => User.VendorId();
    private bool Demo => config.GetValue<bool>("Demo:Enabled");

    // ------------------------------------------------------------ queue

    // GET /api/vendor/queue  ->  the stall, its open orders and today's sales
    [HttpGet("queue")]
    public async Task<IActionResult> Queue()
    {
        var stall = await db.RowAsync("SELECT * FROM vw_stalls WHERE vendor_id = $1", StallId);
        var queue = await db.QueryAsync("SELECT * FROM vw_vendor_order_queue WHERE vendor_id = $1 ORDER BY pickup_time, order_id", StallId);
        var today = await db.RowAsync(
            "SELECT completed_orders, total_sales, gcash_sales, cash_sales FROM vw_report_stall_revenue WHERE vendor_id = $1 AND sales_date = fn_now()::date",
            StallId);
        return Ok(new { now = Now(await db.NowAsync()), stall, queue, today });
    }

    // POST /api/vendor/stall/pause  { minutes }  ->  stop new orders for a while (0 = take orders again)
    [HttpPost("stall/pause")]
    public async Task<IActionResult> Pause(PauseRequest req)
    {
        await db.CallAsync("sp_pause_stall", [StallId, User.UserId(), req.Minutes]);
        return Ok(new
        {
            message = req.Minutes > 0
                ? $"New orders are paused for {req.Minutes} minutes. Orders already placed are not affected."
                : "Your stall is taking new orders again.",
        });
    }

    // POST /api/vendor/stall/open  { open }  ->  open or close the stall
    [HttpPost("stall/open")]
    public async Task<IActionResult> SetOpen(OpenRequest req)
    {
        await db.CallAsync("sp_set_stall_open", [StallId, User.UserId(), req.Open]);
        return Ok(new { message = req.Open ? "Your stall is open for orders." : "Your stall is closed. Customers cannot place new orders." });
    }

    // ------------------------------------------------------------ history

    // GET /api/vendor/history?status=&from=&to=&q=&page=  (&export=csv)
    [HttpGet("history")]
    public async Task<IActionResult> History([FromQuery] string? status, [FromQuery] string? from, [FromQuery] string? to,
        [FromQuery] string? q, [FromQuery] int page = 1, [FromQuery] string? export = null)
    {
        const int per = 50;
        var now = await db.NowAsync();
        string[] statuses = ["all", "Completed", "Cancelled", "Unclaimed", "active"];
        status = statuses.Contains(status) ? status : "all";
        var toD = ParseDate(to) ?? now.Date;
        var fromD = ParseDate(from) ?? toD.AddDays(-6);
        if (fromD > toD)
        {
            (fromD, toD) = (toD, fromD);
        }
        q = (q ?? "").Trim();
        q = q.Length > 60 ? q[..60] : q;

        var where = new List<string> { "vendor_id = $1", "created_at >= $2", "created_at < $3" };
        var args = new List<object?> { StallId, fromD, toD.AddDays(1) };
        if (status == "active")
        {
            where.Add("order_status IN ('Pending', 'Preparing', 'Ready')");
        }
        else if (status != "all")
        {
            args.Add(status);
            where.Add($"order_status = ${args.Count}");
        }
        if (q != "")
        {
            var m = OrderNo().Match(q);
            if (m.Success)
            {
                args.Add(int.Parse(m.Groups[1].Value, CultureInfo.InvariantCulture));
                where.Add($"order_id = ${args.Count}");
            }
            else
            {
                args.Add("%" + q.Replace(@"\", @"\\").Replace("%", @"\%").Replace("_", @"\_") + "%");
                where.Add($"customer ILIKE ${args.Count}");
            }
        }
        var sqlWhere = string.Join(" AND ", where);

        if (export == "csv")
        {
            string[] cols = ["order_id", "created_at", "pickup_time", "customer", "items", "total_amount", "order_status", "method", "payment_status", "gcash_ref_no", "cancelled_by", "cancel_reason"];
            var all = await db.QueryAsync($"SELECT {string.Join(", ", cols)} FROM vw_vendor_order_history WHERE {sqlWhere} ORDER BY created_at, order_id", [.. args]);
            return Csv.File($"orders_{D(fromD)}_to_{D(toD)}.csv", cols, all);
        }

        var summary = await db.RowAsync(
            $"""
            SELECT count(*) AS n,
                   count(*) FILTER (WHERE order_status = 'Completed') AS done,
                   count(*) FILTER (WHERE order_status = 'Cancelled') AS cancelled,
                   count(*) FILTER (WHERE order_status = 'Unclaimed') AS unclaimed,
                   COALESCE(sum(total_amount) FILTER (WHERE order_status = 'Completed'), 0) AS sales
              FROM vw_vendor_order_history WHERE {sqlWhere}
            """, [.. args]);
        var total = Convert.ToInt32(summary!["n"]);
        var pages = Math.Max(1, (int)Math.Ceiling(total / (double)per));
        page = Math.Clamp(page, 1, pages);
        var rows = await db.QueryAsync(
            $"SELECT * FROM vw_vendor_order_history WHERE {sqlWhere} ORDER BY created_at DESC, order_id DESC LIMIT {per} OFFSET {(page - 1) * per}",
            [.. args]);
        return Ok(new { now = Now(now), status, from = D(fromD), to = D(toD), q, page, pages, summary, rows });
    }

    // ------------------------------------------------------------ sales

    // GET /api/vendor/sales?range=today|7|30|90  or  ?from=&to=  (&export=daily|items)
    [HttpGet("sales")]
    public async Task<IActionResult> Sales([FromQuery] string? range, [FromQuery] string? from, [FromQuery] string? to, [FromQuery] string? export)
    {
        var now = await db.NowAsync();
        var today = now.Date;
        var presets = new Dictionary<string, int> { ["today"] = 0, ["7"] = 6, ["30"] = 29, ["90"] = 89 };
        range ??= from is null ? "7" : "custom";
        DateTime fromD, toD;
        if (presets.TryGetValue(range, out var back))
        {
            toD = today;
            fromD = today.AddDays(-back);
        }
        else
        {
            range = "custom";
            toD = ParseDate(to) ?? today;
            fromD = ParseDate(from) ?? toD.AddDays(-6);
            if (fromD > toD)
            {
                (fromD, toD) = (toD, fromD);
            }
        }
        object?[] args = [StallId, fromD, toD];
        const string inRange = "vendor_id = $1 AND sales_date BETWEEN $2::date AND $3::date";

        var daily = await db.QueryAsync(
            $"SELECT sales_date, completed_orders, gcash_sales, cash_sales, total_sales FROM vw_report_stall_revenue WHERE {inRange} ORDER BY sales_date DESC", args);
        var items = await db.QueryAsync(
            $"""
            SELECT item_name, category_name, sum(servings_sold)::integer AS servings_sold, sum(revenue) AS revenue
              FROM vw_report_item_sales_daily WHERE {inRange}
             GROUP BY item_id, item_name, category_name ORDER BY servings_sold DESC, revenue DESC
            """, args);
        if (export == "daily")
        {
            return Csv.File($"sales_daily_{D(fromD)}_to_{D(toD)}.csv", ["sales_date", "completed_orders", "gcash_sales", "cash_sales", "total_sales"], Enumerable.Reverse(daily));
        }
        if (export == "items")
        {
            return Csv.File($"sales_items_{D(fromD)}_to_{D(toD)}.csv", ["item_name", "category_name", "servings_sold", "revenue"], items);
        }
        var hours = await db.QueryAsync(
            $"SELECT hour_of_day, sum(completed_orders)::integer AS orders FROM vw_report_stall_hourly WHERE {inRange} GROUP BY hour_of_day ORDER BY hour_of_day", args);
        var noshow = await db.RowAsync("SELECT * FROM vw_report_no_show_rate WHERE vendor_id = $1", StallId);
        var stall = await db.RowAsync("SELECT stall_name FROM vw_stalls WHERE vendor_id = $1", StallId);
        return Ok(new { now = Now(now), range, from = D(fromD), to = D(toD), stall, daily, items, hours, noshow });
    }

    // ------------------------------------------------------------ menu (photos, servings, visibility)

    // GET /api/vendor/menu-page  ->  every item (hidden ones too), the categories and the photo library
    [HttpGet("menu-page")]
    public async Task<IActionResult> MenuPage()
    {
        var items = await db.QueryAsync("SELECT * FROM vw_vendor_menu WHERE vendor_id = $1 ORDER BY category_name, item_name", StallId);
        var categories = await db.QueryAsync("SELECT category_id, category_name FROM vw_categories ORDER BY category_name");
        return Ok(new { items, categories, library = Sql.PhotoLibrary(), demo = Demo });
    }

    // PUT /api/vendor/menu/{id}/stock  { stockQty }  ->  servings left today (0 = sold out)
    [HttpPut("menu/{id:int}/stock")]
    public async Task<IActionResult> SetStock(int id, StockRequest req)
    {
        var name = await ItemNameAsync(id);
        await db.CallAsync("sp_set_stock", [id, User.UserId(), req.StockQty, null]);
        return Ok(new { message = req.StockQty == 0 ? $"{name} is marked sold out for today." : $"{name}: {req.StockQty} servings left today." });
    }

    // PUT /api/vendor/menu/{id}/visibility  { show }  ->  hide from customers or show again
    [HttpPut("menu/{id:int}/visibility")]
    public async Task<IActionResult> SetVisibility(int id, VisibilityRequest req)
    {
        var name = await ItemNameAsync(id);
        await db.CallAsync("sp_update_menu_item", [id, User.UserId(), null, req.Show]);
        return Ok(new { message = req.Show ? $"{name} is back on the menu." : $"{name} is hidden from customers." });
    }

    // PUT /api/vendor/menu/{id}/photo  { data }  ->  upload the stall's own photo (base64 JPG, PNG or WebP, 2 MB)
    [HttpPut("menu/{id:int}/photo")]
    public async Task<IActionResult> SetPhoto(int id, ImageUpload req)
    {
        if (Demo)
        {
            return ApiErrors.Result(403, "Uploading photos is turned off in the public demo. Pick one of the pictures instead.");
        }
        var (mime, b64, error) = Uploads.Read(req.Data, 2 * 1024 * 1024, "photo");
        if (error is not null)
        {
            return ApiErrors.Result(400, error);
        }
        var name = await ItemNameAsync(id);
        await db.CallAsync("sp_set_item_photo", [id, User.UserId(), mime, b64]);
        return Ok(new { message = $"New photo saved for {name}." });
    }

    // DELETE /api/vendor/menu/{id}/photo  ->  remove the stall's own photo
    [HttpDelete("menu/{id:int}/photo")]
    public async Task<IActionResult> RemovePhoto(int id)
    {
        var name = await ItemNameAsync(id);
        await db.CallAsync("sp_remove_item_photo", [id, User.UserId()]);
        return Ok(new { message = $"Your photo of {name} was removed." });
    }

    // PUT /api/vendor/menu/{id}/picture  { imagePath }  ->  a picture from the library ("" = the category drawing)
    [HttpPut("menu/{id:int}/picture")]
    public async Task<IActionResult> SetPicture(int id, PictureRequest req)
    {
        var pic = req.ImagePath ?? "";
        if (pic != "" && !Sql.IsLibraryPath(pic))
        {
            return ApiErrors.Result(400, "Choose one of the pictures shown.");
        }
        var name = await ItemNameAsync(id);
        await db.CallAsync("sp_set_item_picture", [id, User.UserId(), pic == "" ? null : pic]);
        return Ok(new { message = pic == "" ? $"{name} now shows its category drawing." : $"Picture changed for {name}." });
    }

    // ------------------------------------------------------------ settings

    // GET /api/vendor/settings  ->  the stall and how many GCash orders still wait for payment
    [HttpGet("settings")]
    public async Task<IActionResult> Settings()
    {
        var stall = await db.RowAsync("SELECT * FROM vw_stalls WHERE vendor_id = $1", StallId);
        var waiting = await db.ValueAsync<long>(
            "SELECT count(*) FROM vw_vendor_order_queue WHERE vendor_id = $1 AND order_status = 'Pending' AND method = 'gcash' AND payment_status = 'Pending'",
            StallId);
        return Ok(new { now = Now(await db.NowAsync()), stall, waitingGcash = waiting, demo = Demo });
    }

    // PUT /api/vendor/stall/limits  { prepMinutes, slotCapacity }  (0 = no limit)
    [HttpPut("stall/limits")]
    public async Task<IActionResult> Limits(LimitsRequest req)
    {
        await db.CallAsync("sp_set_order_limits", [StallId, User.UserId(), req.PrepMinutes, req.SlotCapacity == 0 ? null : req.SlotCapacity]);
        return Ok(new { message = "Order limits saved." });
    }

    // PUT /api/vendor/stall/details  { location, opensAt, closesAt, gcashNumber, gcashName }
    [HttpPut("stall/details")]
    public async Task<IActionResult> Details(StallDetailsRequest req)
    {
        if (!TimeOnly.TryParse(req.OpensAt, CultureInfo.InvariantCulture, out var opens)
            || !TimeOnly.TryParse(req.ClosesAt, CultureInfo.InvariantCulture, out var closes))
        {
            return ApiErrors.Result(400, "Enter the opening and closing times.");
        }
        // "23:59" means until the end of the day.
        // TimeOnly is sent as a PostgreSQL time (TimeSpan would be an interval).
        if (closes == new TimeOnly(23, 59))
        {
            closes = new TimeOnly(23, 59, 59);
        }
        await db.CallAsync("sp_update_stall",
            [StallId, User.UserId(), req.Location.Trim(), opens, closes, req.GcashNumber.Trim(), req.GcashName.Trim()]);
        return Ok(new { message = "Stall details saved. Customers see the changes right away." });
    }

    // PUT /api/vendor/stall/qr  { data }  ->  the stall's GCash QR code (base64 image, 1 MB)
    [HttpPut("stall/qr")]
    public async Task<IActionResult> SetQr(ImageUpload req)
    {
        if (Demo)
        {
            return ApiErrors.Result(403, "Uploading a QR code is turned off in the public demo. The sample QR stays.");
        }
        var (mime, b64, error) = Uploads.Read(req.Data, 1024 * 1024, "QR code");
        if (error is not null)
        {
            return ApiErrors.Result(400, error);
        }
        await db.CallAsync("sp_set_gcash_qr", [StallId, User.UserId(), mime, b64]);
        return Ok(new { message = "GCash QR code saved. Customers see it when they pay with GCash." });
    }

    // DELETE /api/vendor/stall/qr
    [HttpDelete("stall/qr")]
    public async Task<IActionResult> RemoveQr()
    {
        if (Demo)
        {
            return ApiErrors.Result(403, "The sample QR codes cannot be removed in the public demo.");
        }
        await db.CallAsync("sp_remove_gcash_qr", [StallId, User.UserId()]);
        return Ok(new { message = "GCash QR code removed. Customers pay with your GCash number only." });
    }

    // ------------------------------------------------------------ helpers

    private async Task<string> ItemNameAsync(int id) =>
        await db.ValueAsync<string>("SELECT item_name FROM vw_vendor_menu WHERE item_id = $1 AND vendor_id = $2", id, StallId) ?? "Item";

    private static DateTime? ParseDate(string? s) =>
        DateTime.TryParseExact(s, "yyyy-MM-dd", CultureInfo.InvariantCulture, DateTimeStyles.None, out var d) ? d : null;

    private static string D(DateTime d) => d.ToString("yyyy-MM-dd", CultureInfo.InvariantCulture);
    private static string Now(DateTime t) => t.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture);

    [GeneratedRegex(@"^#?(\d{1,9})$")]
    private static partial Regex OrderNo();
}
