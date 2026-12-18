using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using CampusFood.Api.Data;
using CampusFood.Api.Infrastructure;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CampusFood.Api.Controllers;

/// <summary>
/// Everything one screen of the site needs, in one answer: the frontend asks
/// GET /api/pages/... and draws the page from it. These read the database's
/// views (vw_stalls, vw_public_menu, vw_customer_orders...), the same ones the
/// stored procedures and reports are built around.
/// </summary>
[ApiController]
[Route("api")]
public sealed class PagesController(CampusFoodContext db, IConfiguration config) : ControllerBase
{
    private bool Demo => config.GetValue<bool>("Demo:Enabled");
    private bool SignedIn => User.Identity?.IsAuthenticated == true;
    private string? Role => User.FindFirstValue(ClaimTypes.Role);

    // GET /api/session  ->  who is signed in, the cart badge, the stall's status (vendors), the clock
    [HttpGet("session")]
    public async Task<IActionResult> Session()
    {
        var now = await db.NowAsync();
        object? user = null, store = null;
        long cart = 0;
        if (SignedIn)
        {
            user = new
            {
                userId = User.UserId(),
                fullName = User.Identity!.Name,
                role = Role,
                vendorId = User.VendorId() is var v && v > 0 ? v : (int?)null,
            };
            if (Role == "customer")
            {
                cart = await db.ValueAsync<long>("SELECT COALESCE(sum(quantity), 0) FROM vw_customer_cart WHERE user_id = $1", User.UserId());
            }
            if (Role == "vendor" && User.VendorId() > 0)
            {
                store = await db.RowAsync(
                    "SELECT vendor_id, stall_name, location, is_open, is_open_now, paused_until, opens_at, closes_at FROM vw_stalls WHERE vendor_id = $1",
                    User.VendorId());
            }
        }
        return Ok(new { user, demo = Demo, demoReset = config["Demo:ResetAt"] ?? "3:00 AM", now = Stamp(now), cart, store });
    }

    // GET /api/pages/home?q=&cat=  ->  stalls, the customer's live orders, popular dishes or search results
    [HttpGet("pages/home")]
    public async Task<IActionResult> Home([FromQuery] string? q, [FromQuery] string? cat)
    {
        var now = await db.NowAsync();
        q = (q ?? "").Trim();
        q = q.Length > 60 ? q[..60] : q;
        cat ??= "";
        var searching = q != "" || cat != "";

        var stalls = await db.WithFactsAsync(await db.QueryAsync("SELECT * FROM vw_stalls ORDER BY is_open_now DESC, stall_name"), now);
        var active = Role == "customer"
            ? await db.QueryAsync(
                """
                SELECT order_id, stall_name, order_status, pickup_time, method, payment_status, gcash_ref_no, total_amount
                  FROM vw_customer_orders
                 WHERE user_id = $1 AND order_status IN ('Pending', 'Preparing', 'Ready')
                 ORDER BY created_at DESC
                """, User.UserId())
            : [];

        const string visible = "SELECT p.* FROM vw_public_menu p JOIN vw_vendor_menu v ON v.item_id = p.item_id WHERE v.is_available";
        if (searching)
        {
            var sql = visible;
            var args = new List<object?>();
            if (cat != "")
            {
                args.Add(cat);
                sql += $" AND p.category_name = ${args.Count}";
            }
            if (q != "")
            {
                args.Add("%" + q.Replace(@"\", @"\\").Replace("%", @"\%").Replace("_", @"\_") + "%");
                var n = args.Count;
                sql += $" AND (p.item_name ILIKE ${n} OR p.stall_name ILIKE ${n} OR p.category_name ILIKE ${n} OR p.description ILIKE ${n})";
            }
            var results = await db.QueryAsync(sql + " ORDER BY p.is_orderable DESC, p.item_name", [.. args]);
            var stallHits = q == "" ? [] : stalls.Where(s =>
                ((string)s["stall_name"]!).Contains(q, StringComparison.OrdinalIgnoreCase) ||
                ((string)s["location"]!).Contains(q, StringComparison.OrdinalIgnoreCase)).ToList();
            return Ok(new { now = Stamp(now), stalls, active, results, stallHits });
        }

        var popular = await db.QueryAsync(
            """
            SELECT p.* FROM vw_report_best_sellers b
              JOIN vw_public_menu p ON p.item_id = b.item_id
              JOIN vw_vendor_menu v ON v.item_id = b.item_id
             WHERE v.is_available
             ORDER BY b.servings_sold DESC LIMIT 10
            """);
        return Ok(new { now = Stamp(now), stalls, active, popular });
    }

    // GET /api/pages/stall/{id}  ->  the stall, its menu and this customer's cart lines from it
    [HttpGet("pages/stall/{id:int}")]
    public async Task<IActionResult> Stall(int id)
    {
        var now = await db.NowAsync();
        var row = await db.RowAsync("SELECT * FROM vw_stalls WHERE vendor_id = $1", id);
        if (row is null)
        {
            return ApiErrors.Result(404, "That stall does not exist.");
        }
        var stall = (await db.WithFactsAsync([row], now))[0];
        // Items the stall has hidden (is_available false) are not shown at all.
        var items = await db.QueryAsync(
            """
            SELECT p.* FROM vw_public_menu p JOIN vw_vendor_menu v ON v.item_id = p.item_id
             WHERE p.vendor_id = $1 AND v.is_available
             ORDER BY p.category_name, p.item_name
            """, id);
        var lines = Role == "customer" ? await CartLinesAsync(id) : [];
        return Ok(new { now = Stamp(now), stall, items, lines });
    }

    // GET /api/pages/checkout  ->  the cart grouped by stall, with pickup times and cash eligibility
    [HttpGet("pages/checkout")]
    [Authorize(Roles = "customer")]
    public async Task<IActionResult> Checkout()
    {
        var now = await db.NowAsync();
        var lines = await CartLinesAsync(null);
        var profile = await db.RowAsync("SELECT cash_allowed, unclaimed_cash_30d FROM vw_user_profile WHERE user_id = $1", User.UserId());
        var activeCount = await db.ValueAsync<long>(
            "SELECT count(*) FROM vw_customer_orders WHERE user_id = $1 AND order_status IN ('Pending','Preparing','Ready')", User.UserId());
        var ids = lines.Select(l => (int)l["vendor_id"]!).Distinct().ToArray();
        var stalls = ids.Length == 0 ? [] : await db.WithFactsAsync(await db.QueryAsync("SELECT * FROM vw_stalls WHERE vendor_id = ANY($1)", ids), now);
        var slots = await db.PickupSlotsAsync(stalls, now);
        foreach (var s in stalls)
        {
            s["slots"] = slots.TryGetValue((int)s["vendor_id"]!, out var list) ? list : new List<string>();
        }
        return Ok(new { now = Stamp(now), lines, stalls, profile, activeCount });
    }

    // GET /api/pages/order/{id}  ->  one order: its customer, the stall that got it, or an admin
    [HttpGet("pages/order/{id:int}")]
    [Authorize]
    public async Task<IActionResult> Order(int id)
    {
        var now = await db.NowAsync();
        var order = await db.RowAsync("SELECT * FROM vw_customer_orders WHERE order_id = $1", id);
        if (order is null || !MaySee(order))
        {
            return ApiErrors.Result(404, "Order not found.");
        }
        var lines = await db.QueryAsync("SELECT * FROM vw_order_receipt WHERE order_id = $1 ORDER BY item_name", id);
        var stall = await db.RowAsync("SELECT vendor_id, stall_name, location FROM vw_stalls WHERE vendor_id = $1", order["vendor_id"]);
        var cats = await db.QueryAsync("SELECT item_name, category_name, image_path FROM vw_public_menu WHERE vendor_id = $1", order["vendor_id"]);
        return Ok(new { now = Stamp(now), order, lines, stall, cats, isOwner = Role == "customer" });
    }

    // GET /api/pages/orders?show=active|past&page=1  ->  the customer's orders, 15 a page
    [HttpGet("pages/orders")]
    [Authorize(Roles = "customer")]
    public async Task<IActionResult> MyOrders([FromQuery] string? show, [FromQuery] int page = 1)
    {
        const int per = 15;
        var past = show == "past";
        var where = "user_id = $1 AND order_status " + (past ? "NOT " : "") + "IN ('Pending','Preparing','Ready')";
        var total = await db.ValueAsync<long>($"SELECT count(*) FROM vw_customer_orders WHERE {where}", User.UserId());
        var activeTotal = await db.ValueAsync<long>(
            "SELECT count(*) FROM vw_customer_orders WHERE user_id = $1 AND order_status IN ('Pending','Preparing','Ready')", User.UserId());
        var pages = Math.Max(1, (int)Math.Ceiling(total / (double)per));
        page = Math.Clamp(page, 1, pages);
        var orders = await db.QueryAsync(
            $"SELECT * FROM vw_customer_orders WHERE {where} ORDER BY created_at DESC, order_id DESC LIMIT {per} OFFSET {(page - 1) * per}",
            User.UserId());
        var sums = await db.SummariesAsync();
        var mainCat = orders.Select(o => (int)o["vendor_id"]!).Distinct()
            .ToDictionary(v => v.ToString(), v => sums.TryGetValue(v, out var s) ? (string)s["main"]! : "Other");
        return Ok(new { now = Stamp(await db.NowAsync()), show = past ? "past" : "active", page, pages, activeTotal, orders, mainCat });
    }

    // GET /api/pages/account  ->  the signed-in user's profile
    [HttpGet("pages/account")]
    [Authorize]
    public async Task<IActionResult> Account()
    {
        var profile = await db.RowAsync("SELECT * FROM vw_user_profile WHERE user_id = $1", User.UserId());
        return profile is null ? ApiErrors.Result(404, "Account not found.") : Ok(new { profile, demo = Demo });
    }

    // GET /api/status?order=12 | ?scope=customer|vendor|admin  ->  { v } (+ latest for the stall queue)
    // A short fingerprint of the orders on a page: when it changes, the page draws itself again.
    [HttpGet("status")]
    [Authorize]
    public async Task<IActionResult> Status([FromQuery] int? order, [FromQuery] string? scope)
    {
        List<Dictionary<string, object?>> rows;
        if (order is int oid)
        {
            var o = await db.RowAsync(
                "SELECT order_id, user_id, vendor_id, order_status, payment_status, gcash_ref_no FROM vw_customer_orders WHERE order_id = $1", oid);
            if (o is null || !MaySee(o))
            {
                return ApiErrors.Result(404, "Order not found.");
            }
            o.Remove("user_id");
            o.Remove("vendor_id");
            rows = [o];
        }
        else if (scope == "customer" && Role == "customer")
        {
            rows = await db.QueryAsync(
                "SELECT order_id, order_status, payment_status FROM vw_customer_orders WHERE user_id = $1 AND (order_status IN ('Pending','Preparing','Ready') OR created_at >= CURRENT_DATE) ORDER BY order_id",
                User.UserId());
        }
        else if (scope == "vendor" && Role == "vendor")
        {
            rows = await db.QueryAsync(
                "SELECT order_id, order_status, payment_status, gcash_ref_no FROM vw_vendor_order_queue WHERE vendor_id = $1 ORDER BY order_id",
                User.VendorId());
        }
        else if (scope == "admin" && Role == "admin")
        {
            rows = await db.QueryAsync("SELECT order_id, order_status, payment_status, gcash_ref_no FROM vw_vendor_order_queue ORDER BY order_id");
        }
        else
        {
            return ApiErrors.Result(400, "Unknown status request.");
        }
        Response.Headers.CacheControl = "no-store";
        var v = Convert.ToHexString(MD5.HashData(Encoding.UTF8.GetBytes(JsonSerializer.Serialize(rows))));
        if (scope == "vendor")
        {
            return Ok(new { v, latest = rows.Count == 0 ? 0 : rows.Max(r => (int)r["order_id"]!) });
        }
        return Ok(new { v });
    }

    // Cart lines with each item's category and picture (for the thumbnails).
    private Task<List<Dictionary<string, object?>>> CartLinesAsync(int? vendorId) => db.QueryAsync(
        """
        SELECT c.user_id, c.vendor_id, c.stall_name, c.item_id, c.item_name, c.price, c.quantity, c.line_total, c.in_stock,
               COALESCE(m.category_name, 'Other') AS category_name, m.image_path
          FROM vw_customer_cart c LEFT JOIN vw_vendor_menu m ON m.item_id = c.item_id
         WHERE c.user_id = $1 AND ($2::integer IS NULL OR c.vendor_id = $2)
         ORDER BY c.stall_name, c.item_name
        """, User.UserId(), vendorId);

    private bool MaySee(Dictionary<string, object?> order) => Role switch
    {
        "customer" => (int)order["user_id"]! == User.UserId(),
        "vendor" => (int)order["vendor_id"]! == User.VendorId(),
        "admin" => true,
        _ => false,
    };

    private static string Stamp(DateTime t) => t.ToString("yyyy-MM-dd'T'HH:mm:ss", System.Globalization.CultureInfo.InvariantCulture);
}
