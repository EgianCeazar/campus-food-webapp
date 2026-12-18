using System.Globalization;
using CampusFood.Api.Data;
using CampusFood.Api.Infrastructure;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace CampusFood.Api.Controllers;

/// <summary>The cafeteria office: reports, live orders of every stall, stalls, customers and the audit log.</summary>
[ApiController]
[Route("api/admin")]
[Authorize(Roles = "admin")]
public sealed class AdminController(CampusFoodContext db) : ControllerBase
{
    // GET /api/admin/dashboard?days=7|14|30  (&export=csv)
    [HttpGet("dashboard")]
    public async Task<IActionResult> Dashboard([FromQuery] int days = 7, [FromQuery] string? export = null)
    {
        days = days is 7 or 14 or 30 ? days : 7;
        var now = await db.NowAsync();
        var revenue = await db.QueryAsync(
            """
            SELECT sales_date, vendor_id, stall_name, completed_orders, gcash_sales, cash_sales, total_sales
              FROM vw_report_stall_revenue
             WHERE sales_date >= fn_now()::date - $1::integer
             ORDER BY sales_date DESC, total_sales DESC
            """, days - 1);
        if (export == "csv")
        {
            return Csv.File($"stall_revenue_last{days}days_{now:yyyyMMdd}.csv",
                ["sales_date", "stall_name", "completed_orders", "gcash_sales", "cash_sales", "total_sales"], revenue);
        }
        var today = await db.ValueAsync<decimal>("SELECT COALESCE(sum(total_sales), 0) FROM vw_report_stall_revenue WHERE sales_date = fn_now()::date");
        var live = await db.ValueAsync<long>("SELECT count(*) FROM vw_vendor_order_queue");
        var peak = await db.QueryAsync("SELECT hour_of_day, total_orders, avg_orders_per_day FROM vw_report_peak_hours ORDER BY hour_of_day");
        var best = await db.QueryAsync("SELECT stall_name, item_name, servings_sold, revenue FROM vw_report_best_sellers ORDER BY servings_sold DESC LIMIT 10");
        var noshow = await db.QueryAsync("SELECT * FROM vw_report_no_show_rate ORDER BY no_show_rate_pct DESC NULLS LAST");
        return Ok(new { now = Stamp(now), days, revenue, today, live, peak, best, noshow });
    }

    // GET /api/admin/orders  ->  every open order of every stall
    [HttpGet("orders")]
    public async Task<IActionResult> Orders()
    {
        var queue = await db.QueryAsync(
            "SELECT q.*, s.stall_name FROM vw_vendor_order_queue q JOIN vw_stalls s ON s.vendor_id = q.vendor_id ORDER BY q.pickup_time, q.order_id");
        return Ok(new { now = Stamp(await db.NowAsync()), queue });
    }

    // GET /api/admin/stalls
    [HttpGet("stalls")]
    public async Task<IActionResult> Stalls()
    {
        var stalls = await db.QueryAsync("SELECT * FROM vw_stalls ORDER BY stall_name");
        var counts = await db.QueryAsync("SELECT vendor_id, count(*) AS n FROM vw_vendor_order_queue GROUP BY vendor_id");
        var sums = await db.SummariesAsync();
        foreach (var s in stalls)
        {
            var vid = (int)s["vendor_id"]!;
            s["live_orders"] = counts.FirstOrDefault(c => (int)c["vendor_id"]! == vid)?["n"] ?? 0L;
            s["summary"] = sums.TryGetValue(vid, out var sum) ? sum : Data.Stalls.EmptySummary();
        }
        return Ok(new { stalls });
    }

    // POST /api/admin/stalls/{id}/open  { open }  ->  open or close any stall
    // Waits for checkouts running at that stall to finish (the procedure takes a lock).
    [HttpPost("stalls/{id:int}/open")]
    public async Task<IActionResult> SetOpen(int id, OpenRequest req)
    {
        await db.CallAsync("sp_set_stall_open", [id, User.UserId(), req.Open]);
        var name = await db.ValueAsync<string>("SELECT stall_name FROM vw_stalls WHERE vendor_id = $1", id);
        return Ok(new { message = req.Open ? $"{name} is open for orders." : $"{name} is closed for new orders." });
    }

    // GET /api/admin/customers?q=&show=watch|all
    [HttpGet("customers")]
    public async Task<IActionResult> Customers([FromQuery] string? q, [FromQuery] string? show)
    {
        q = (q ?? "").Trim();
        q = q.Length > 60 ? q[..60] : q;
        show = show == "all" ? "all" : "watch";
        var where = new List<string> { "role = 'customer'" };
        var args = new List<object?>();
        if (q != "")
        {
            args.Add("%" + q.Replace(@"\", @"\\").Replace("%", @"\%").Replace("_", @"\_") + "%");
            where.Add("(full_name ILIKE $1 OR email ILIKE $1 OR student_no ILIKE $1)");
        }
        if (show == "watch")
        {
            where.Add("unclaimed_cash_30d > 0");
        }
        var customers = await db.QueryAsync(
            $"""
            SELECT user_id, student_no, full_name, email, mobile_no, is_active, created_at, unclaimed_cash_30d, cash_allowed
              FROM vw_user_profile WHERE {string.Join(" AND ", where)}
             ORDER BY unclaimed_cash_30d DESC, full_name LIMIT 200
            """, [.. args]);
        return Ok(new { q, show, customers });
    }

    // POST /api/admin/customers/{id}/lift-penalty  ->  forgive the unclaimed cash orders up to now
    [HttpPost("customers/{id:int}/lift-penalty")]
    public async Task<IActionResult> LiftPenalty(int id)
    {
        await db.CallAsync("sp_lift_penalty", [id, User.UserId()]);
        var name = await db.ValueAsync<string>("SELECT full_name FROM vw_user_profile WHERE user_id = $1", id);
        return Ok(new { message = $"Penalty lifted. {name} can order with cash again." });
    }

    // GET /api/admin/audit?table=&record=&page=  ->  50 entries a page, newest first
    [HttpGet("audit")]
    public async Task<IActionResult> Audit([FromQuery] string? table, [FromQuery] int? record, [FromQuery] int page = 1)
    {
        const int per = 50;
        string[] tables = ["orders", "payments", "menu_items", "users", "vendors"];
        table = tables.Contains(table) ? table : "";
        var where = new List<string>();
        var args = new List<object?>();
        if (table != "")
        {
            args.Add(table);
            where.Add($"table_name = ${args.Count}");
        }
        if (record is int r && r > 0)
        {
            args.Add(r);
            where.Add($"record_id = ${args.Count}");
        }
        var sqlWhere = where.Count > 0 ? "WHERE " + string.Join(" AND ", where) : "";
        var total = await db.ValueAsync<long>($"SELECT count(*) FROM vw_audit_trail {sqlWhere}", [.. args]);
        var pages = Math.Max(1, (int)Math.Ceiling(total / (double)per));
        page = Math.Clamp(page, 1, pages);
        var rows = await db.QueryAsync($"SELECT * FROM vw_audit_trail {sqlWhere} ORDER BY log_id DESC LIMIT {per} OFFSET {(page - 1) * per}", [.. args]);
        return Ok(new { now = Stamp(await db.NowAsync()), tables, table, record, page, pages, total, rows });
    }

    private static string Stamp(DateTime t) => t.ToString("yyyy-MM-dd'T'HH:mm:ss", CultureInfo.InvariantCulture);
}
