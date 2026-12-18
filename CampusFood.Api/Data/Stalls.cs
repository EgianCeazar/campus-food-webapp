using System.Globalization;

namespace CampusFood.Api.Data;

/// <summary>Facts about stalls that several pages show: card summaries and pickup times.</summary>
public static class Stalls
{
    /// <summary>
    /// Per stall: its categories (most items first), lowest price, main and
    /// second category (for the drawings) and the first menu photo (for the cover).
    /// Read from vw_vendor_menu, items on the menu only.
    /// </summary>
    public static async Task<Dictionary<int, Dictionary<string, object?>>> SummariesAsync(this CampusFoodContext db)
    {
        var rows = await db.QueryAsync(
            """
            SELECT vendor_id, category_name, count(*) AS n, min(price) AS min_price
              FROM vw_vendor_menu WHERE is_available
             GROUP BY vendor_id, category_name
             ORDER BY vendor_id, n DESC, category_name
            """);
        var photos = await db.QueryAsync(
            "SELECT vendor_id, image_path FROM vw_vendor_menu WHERE is_available AND image_path IS NOT NULL ORDER BY vendor_id, item_id");

        var outp = new Dictionary<int, Dictionary<string, object?>>();
        foreach (var r in rows)
        {
            var v = (int)r["vendor_id"]!;
            if (!outp.TryGetValue(v, out var s))
            {
                s = new() { ["cats"] = new List<string>(), ["min"] = decimal.MaxValue, ["photo"] = null };
                outp[v] = s;
            }
            ((List<string>)s["cats"]!).Add((string)r["category_name"]!);
            s["min"] = Math.Min((decimal)s["min"]!, (decimal)r["min_price"]!);
        }
        foreach (var r in photos)
        {
            var v = (int)r["vendor_id"]!;
            if (outp.TryGetValue(v, out var s) && s["photo"] is null && r["image_path"] is string url)
            {
                s["photo"] = url;
            }
        }
        foreach (var s in outp.Values)
        {
            var cats = (List<string>)s["cats"]!;
            s["main"] = cats[0];
            s["second"] = cats.Count > 1 ? cats[1] : cats[0];
        }
        return outp;
    }

    public static Dictionary<string, object?> EmptySummary() =>
        new() { ["cats"] = new List<string>(), ["min"] = 0m, ["main"] = "Other", ["second"] = "Other", ["photo"] = null };

    /// <summary>
    /// Today's pickup times for each stall in the list that is taking orders:
    /// every 10 minutes from now + the stall's prep time (rounded up) until it
    /// closes, leaving out times that already have as many orders as the stall
    /// accepts. sp_checkout checks the same rules again.
    /// </summary>
    public static async Task<Dictionary<int, List<string>>> PickupSlotsAsync(
        this CampusFoodContext db, IEnumerable<Dictionary<string, object?>> stalls, DateTime now)
    {
        var open = stalls.Where(s => s["is_open_now"] is true).ToList();
        var result = new Dictionary<int, List<string>>();
        if (open.Count == 0)
        {
            return result;
        }
        var load = await db.QueryAsync("SELECT vendor_id, slot_start, orders FROM vw_pickup_slot_load");
        foreach (var s in open)
        {
            var vid = (int)s["vendor_id"]!;
            var prep = Convert.ToInt32(s["prep_minutes"] ?? 10);
            var cap = s["slot_capacity"] is null ? 0 : Convert.ToInt32(s["slot_capacity"]);
            var full = cap <= 0
                ? new HashSet<string>()
                : load.Where(l => (int)l["vendor_id"]! == vid && Convert.ToInt32(l["orders"]) >= cap)
                      .Select(l => ((string)l["slot_start"]!)[..16]).ToHashSet();

            var start = now.AddMinutes(prep + 1);
            var ticks = TimeSpan.FromMinutes(10).Ticks;
            start = new DateTime((start.Ticks + ticks - 1) / ticks * ticks);
            var end = now.Date + TimeSpan.Parse((string)s["closes_at"]!, CultureInfo.InvariantCulture);
            var slots = new List<string>();
            for (var t = start; t <= end && t.Date == now.Date; t = t.AddMinutes(10))
            {
                var key = t.ToString("yyyy-MM-dd'T'HH:mm", CultureInfo.InvariantCulture);
                if (!full.Contains(key))
                {
                    slots.Add(key + ":00");
                }
            }
            result[vid] = slots;
        }
        return result;
    }

    /// <summary>Adds "summary" and "earliest" (first pickup time today, or null) to vw_stalls rows.</summary>
    public static async Task<List<Dictionary<string, object?>>> WithFactsAsync(
        this CampusFoodContext db, List<Dictionary<string, object?>> stalls, DateTime now)
    {
        var sums = await db.SummariesAsync();
        var slots = await db.PickupSlotsAsync(stalls, now);
        foreach (var s in stalls)
        {
            var vid = (int)s["vendor_id"]!;
            s["summary"] = sums.TryGetValue(vid, out var sum) ? sum : EmptySummary();
            s["earliest"] = slots.TryGetValue(vid, out var list) && list.Count > 0 ? list[0] : null;
        }
        return stalls;
    }
}
