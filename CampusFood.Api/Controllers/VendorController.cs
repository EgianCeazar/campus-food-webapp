using CampusFood.Api.Data;
using CampusFood.Api.Infrastructure;
using CampusFood.Api.Models;
using CampusFood.Api.Models.Entities;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CampusFood.Api.Controllers;

/// <summary>
/// The stall owner's screens. Menu items: full CRUD with EF Core inside a
/// transaction that tells the audit triggers who is acting. Orders: LINQ for
/// the queue, stored procedures for status and payment changes.
/// A vendor can only touch their own stall (the stall id comes from the login).
/// </summary>
[ApiController]
[Route("api/vendor")]
[Authorize(Roles = "vendor")]
public sealed class VendorController(CampusFoodContext db) : ControllerBase
{
    private int StallId => User.VendorId();

    // ------------------------------------------------------------ menu CRUD

    // GET /api/vendor/menu  ->  200 [ MenuItemDto ]
    [HttpGet("menu")]
    public async Task<IActionResult> GetMenu() =>
        Ok(await db.MenuItems.AsNoTracking()
            .Where(i => i.VendorId == StallId && !i.IsArchived)
            .OrderBy(i => i.Category.CategoryName).ThenBy(i => i.ItemName)
            .Select(MenuItemDto.FromEntity)
            .ToListAsync());

    // POST /api/vendor/menu  { itemName, description, categoryId, price, dailyServings, stockQty, isAvailable }  ->  201 | 400 | 409
    [HttpPost("menu")]
    public async Task<IActionResult> Create(MenuItemRequest req)
    {
        if (await NameTakenAsync(req.ItemName, exceptItemId: null))
        {
            return ApiErrors.Result(409, $"Your stall already has an item called \"{req.ItemName.Trim()}\".");
        }
        if (!await db.Categories.AnyAsync(c => c.CategoryId == req.CategoryId))
        {
            return ApiErrors.Result(400, "Choose a category.");
        }

        var item = new MenuItem
        {
            VendorId = StallId,
            CategoryId = req.CategoryId,
            ItemName = req.ItemName.Trim(),
            Description = string.IsNullOrWhiteSpace(req.Description) ? null : req.Description.Trim(),
            Price = req.Price,
            DailyServings = req.DailyServings,
            StockQty = req.StockQty,
            IsAvailable = req.IsAvailable,
        };
        await db.InTransactionAsync(User.UserId(), async () =>
        {
            db.MenuItems.Add(item);
            await db.SaveChangesAsync();   // INSERT ... RETURNING item_id; audit trigger logs ITEM_ADDED
        });

        var dto = await db.MenuItems.AsNoTracking().Where(i => i.ItemId == item.ItemId)
            .Select(MenuItemDto.FromEntity).FirstAsync();
        return CreatedAtAction(nameof(GetMenu), null, dto);
    }

    // PUT /api/vendor/menu/{id}  { ...same fields }  ->  200 | 400 | 404 | 409
    [HttpPut("menu/{id:int}")]
    public async Task<IActionResult> Update(int id, MenuItemRequest req)
    {
        var item = await db.MenuItems.FirstOrDefaultAsync(i => i.ItemId == id && i.VendorId == StallId && !i.IsArchived);
        if (item is null)
        {
            return ApiErrors.Result(404, "Menu item not found for your stall.");
        }
        if (await NameTakenAsync(req.ItemName, exceptItemId: id))
        {
            return ApiErrors.Result(409, $"Your stall already has an item called \"{req.ItemName.Trim()}\".");
        }
        if (!await db.Categories.AnyAsync(c => c.CategoryId == req.CategoryId))
        {
            return ApiErrors.Result(400, "Choose a category.");
        }

        item.ItemName = req.ItemName.Trim();
        item.Description = string.IsNullOrWhiteSpace(req.Description) ? null : req.Description.Trim();
        item.CategoryId = req.CategoryId;
        item.Price = req.Price;
        item.DailyServings = req.DailyServings;
        item.StockQty = req.StockQty;
        item.IsAvailable = req.IsAvailable;
        // EF Core sends only the columns that changed; the audit trigger logs
        // price, name and availability changes with this user's id.
        await db.InTransactionAsync(User.UserId(), () => db.SaveChangesAsync());

        var dto = await db.MenuItems.AsNoTracking().Where(i => i.ItemId == id)
            .Select(MenuItemDto.FromEntity).FirstAsync();
        return Ok(dto);
    }

    // DELETE /api/vendor/menu/{id}  ->  204 | 404
    // Archives the item (is_archived = true): past orders still point to it,
    // so the row stays for the order history and the reports.
    [HttpDelete("menu/{id:int}")]
    public async Task<IActionResult> Delete(int id)
    {
        var item = await db.MenuItems.FirstOrDefaultAsync(i => i.ItemId == id && i.VendorId == StallId && !i.IsArchived);
        if (item is null)
        {
            return ApiErrors.Result(404, "Menu item not found for your stall.");
        }
        item.IsArchived = true;
        item.IsAvailable = false;
        await db.InTransactionAsync(User.UserId(), async () =>
        {
            // Nobody can check it out any more: take it out of every cart too.
            await db.CartItems.Where(c => c.ItemId == id).ExecuteDeleteAsync();
            await db.SaveChangesAsync();
        });
        return NoContent();
    }

    private Task<bool> NameTakenAsync(string name, int? exceptItemId)
    {
        var lower = name.Trim().ToLower();
        return db.MenuItems.AnyAsync(i => i.VendorId == StallId && !i.IsArchived
                                          && i.ItemName.ToLower() == lower
                                          && (exceptItemId == null || i.ItemId != exceptItemId));
    }

    // ------------------------------------------------------------ orders

    // GET /api/vendor/orders?view=active|done  ->  200 [ OrderDto ]
    [HttpGet("orders")]
    public async Task<IActionResult> GetOrders([FromQuery] string view = "active")
    {
        var now = await db.NowAsync();
        var query = db.Orders.AsNoTracking().Where(o => o.VendorId == StallId);
        query = view == "done"
            ? query.Where(o => !new[] { "Pending", "Preparing", "Ready" }.Contains(o.OrderStatus) && o.UpdatedAt >= now.Date)
                   .OrderByDescending(o => o.UpdatedAt)
            : query.Where(o => new[] { "Pending", "Preparing", "Ready" }.Contains(o.OrderStatus))
                   .OrderBy(o => o.PickupTime);
        return Ok(await query.Select(OrderProjection.ToDto(includeCustomer: true)).Take(100).ToListAsync());
    }

    // PATCH /api/vendor/orders/{id}/status  { status }  ->  200 | 400 | 409
    // The order life cycle (Pending -> Preparing -> Ready -> Completed) is
    // enforced by the database trigger trg_orders_lifecycle.
    [HttpPatch("orders/{id:int}/status")]
    public async Task<IActionResult> SetStatus(int id, StatusRequest req)
    {
        await db.CallAsync("sp_update_order_status", [id, User.UserId(), req.Status]);
        return Ok(new { orderId = id, status = req.Status, message = $"Order #{id} is now {req.Status}." });
    }

    // POST /api/vendor/orders/{id}/confirm-gcash  ->  200 | 409
    [HttpPost("orders/{id:int}/confirm-gcash")]
    public async Task<IActionResult> ConfirmGcash(int id)
    {
        await db.CallAsync("sp_confirm_gcash", [id, User.UserId()]);
        return Ok(new { orderId = id, message = $"GCash payment for order #{id} confirmed." });
    }

    // POST /api/vendor/orders/{id}/collect-cash  { amountTendered }  ->  200 { change } | 400 | 409
    [HttpPost("orders/{id:int}/collect-cash")]
    public async Task<IActionResult> CollectCash(int id, CashRequest req)
    {
        var row = await db.CallAsync("sp_collect_cash", [id, User.UserId(), req.AmountTendered], outCount: 1);
        var change = Convert.ToDecimal(row[0] ?? 0m);
        return Ok(new { orderId = id, change, message = $"Cash received. Change: ₱{change:0.00}. Order #{id} completed." });
    }

    // POST /api/vendor/orders/{id}/cancel  { reason }  ->  200 | 409
    [HttpPost("orders/{id:int}/cancel")]
    public async Task<IActionResult> Cancel(int id, CancelRequest req)
    {
        await db.CallAsync("sp_cancel_order", [id, User.UserId(), string.IsNullOrWhiteSpace(req.Reason) ? "Cancelled by the stall" : req.Reason.Trim()]);
        return Ok(new { orderId = id, message = $"Order #{id} cancelled." });
    }
}
