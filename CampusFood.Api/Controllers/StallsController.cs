using CampusFood.Api.Data;
using CampusFood.Api.Infrastructure;
using CampusFood.Api.Models;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CampusFood.Api.Controllers;

/// <summary>Public browsing: stalls, menus, categories, photos, pickup times. Read-only LINQ.</summary>
[ApiController]
[Route("api")]
public sealed class StallsController(CampusFoodContext db) : ControllerBase
{
    // GET /api/stalls  ->  200 [ { vendorId, stallName, location, opensAt, closesAt, isOpenNow, itemCount } ]
    [HttpGet("stalls")]
    public async Task<IActionResult> GetStalls()
    {
        var now = await db.NowAsync();
        var time = TimeOnly.FromDateTime(now);
        var stalls = await db.Vendors
            .AsNoTracking()
            .OrderBy(v => v.StallName)
            .Select(v => new
            {
                v.VendorId,
                v.StallName,
                v.Location,
                v.OpensAt,
                v.ClosesAt,
                v.PrepMinutes,
                IsOpenNow = v.IsOpen && time >= v.OpensAt && time <= v.ClosesAt
                            && (v.PausedUntil == null || v.PausedUntil <= now),
                PausedUntil = v.PausedUntil > now ? v.PausedUntil : null,
                ItemCount = v.MenuItems.Count(i => !i.IsArchived && i.IsAvailable && i.StockQty > 0),
            })
            .ToListAsync();
        return Ok(stalls);
    }

    // GET /api/stalls/{id}  ->  200 { ... } | 404
    [HttpGet("stalls/{id:int}")]
    public async Task<IActionResult> GetStall(int id)
    {
        var now = await db.NowAsync();
        var time = TimeOnly.FromDateTime(now);
        var stall = await db.Vendors
            .AsNoTracking()
            .Where(v => v.VendorId == id)
            .Select(v => new
            {
                v.VendorId, v.StallName, v.Location, v.OpensAt, v.ClosesAt, v.PrepMinutes,
                v.GcashNumber, v.GcashName,
                HasQr = v.VendorGcashQr != null,
                IsOpenNow = v.IsOpen && time >= v.OpensAt && time <= v.ClosesAt
                            && (v.PausedUntil == null || v.PausedUntil <= now),
                PausedUntil = v.PausedUntil > now ? v.PausedUntil : null,
            })
            .FirstOrDefaultAsync();
        return stall is null ? ApiErrors.Result(404, "Stall not found.") : Ok(stall);
    }

    // GET /api/stalls/{id}/menu  ->  200 [ MenuItemDto ] (items the stall has not removed)
    [HttpGet("stalls/{id:int}/menu")]
    public async Task<IActionResult> GetMenu(int id)
    {
        if (!await db.Vendors.AnyAsync(v => v.VendorId == id))
        {
            return ApiErrors.Result(404, "Stall not found.");
        }
        var items = await db.MenuItems
            .AsNoTracking()
            .Where(i => i.VendorId == id && !i.IsArchived)
            .OrderBy(i => i.Category.CategoryName).ThenBy(i => i.ItemName)
            .Select(MenuItemDto.FromEntity)
            .ToListAsync();
        return Ok(items);
    }

    // GET /api/stalls/{id}/pickup-slots  ->  200 [ "2026-12-18T12:30:00", ... ]
    // Same rules as the database's sp_checkout: today, at least the prep time
    // ahead, before closing, and not in a 10-minute slot that is already full.
    [HttpGet("stalls/{id:int}/pickup-slots")]
    public async Task<IActionResult> GetPickupSlots(int id)
    {
        var stall = await db.Vendors.AsNoTracking()
            .Where(v => v.VendorId == id)
            .Select(v => new { v.PrepMinutes, v.ClosesAt, v.SlotCapacity })
            .FirstOrDefaultAsync();
        if (stall is null)
        {
            return ApiErrors.Result(404, "Stall not found.");
        }

        var now = await db.NowAsync();
        var first = now.AddMinutes(stall.PrepMinutes + 1);
        first = new DateTime(first.Year, first.Month, first.Day, first.Hour, 0, 0)
            .AddMinutes(Math.Ceiling(first.Minute / 10.0 + first.Second / 600.0) * 10);
        var closes = now.Date + stall.ClosesAt.ToTimeSpan();

        var full = new HashSet<DateTime>();
        if (stall.SlotCapacity is short cap)
        {
            var today = await db.Orders.AsNoTracking()
                .Where(o => o.VendorId == id && o.OrderStatus != "Cancelled"
                            && o.PickupTime >= now.Date && o.PickupTime < now.Date.AddDays(1))
                .Select(o => o.PickupTime)
                .ToListAsync();
            foreach (var g in today.GroupBy(t => new DateTime(t.Year, t.Month, t.Day, t.Hour, t.Minute / 10 * 10, 0)))
            {
                if (g.Count() >= cap)
                {
                    full.Add(g.Key);
                }
            }
        }

        var slots = new List<DateTime>();
        for (var t = first; t <= closes && t.Date == now.Date; t = t.AddMinutes(10))
        {
            if (!full.Contains(t))
            {
                slots.Add(t);
            }
        }
        return Ok(slots);
    }

    // GET /api/categories  ->  200 [ { categoryId, categoryName } ]
    [HttpGet("categories")]
    public async Task<IActionResult> GetCategories() =>
        Ok(await db.Categories.AsNoTracking().OrderBy(c => c.CategoryName)
            .Select(c => new { c.CategoryId, c.CategoryName }).ToListAsync());

    // GET /api/menu/{id}/photo  ->  the stall's uploaded photo (image bytes) | 404
    [HttpGet("menu/{id:int}/photo")]
    public async Task<IActionResult> GetPhoto(int id)
    {
        var photo = await db.MenuItemPhotos.AsNoTracking().FirstOrDefaultAsync(p => p.ItemId == id);
        if (photo is null)
        {
            return NotFound();
        }
        Response.Headers.CacheControl = "public, max-age=31536000, immutable";   // the URL changes with the photo
        return File(photo.Image, photo.MimeType);
    }

    // GET /api/stalls/{id}/gcash-qr  ->  the stall's GCash QR image | 404
    [HttpGet("stalls/{id:int}/gcash-qr")]
    public async Task<IActionResult> GetGcashQr(int id, [FromQuery] bool download = false)
    {
        var qr = await db.VendorGcashQrs.AsNoTracking()
            .Where(q => q.VendorId == id)
            .Select(q => new { q.Image, q.MimeType, q.Vendor.StallName })
            .FirstOrDefaultAsync();
        if (qr is null)
        {
            return NotFound();
        }
        if (!download)
        {
            return File(qr.Image, qr.MimeType);
        }
        var ext = qr.MimeType.Split('/')[1].Replace("jpeg", "jpg");
        var slug = System.Text.RegularExpressions.Regex.Replace(qr.StallName.ToLowerInvariant(), "[^a-z0-9]+", "-").Trim('-');
        return File(qr.Image, qr.MimeType, $"gcash-qr-{slug}.{ext}");
    }
}
