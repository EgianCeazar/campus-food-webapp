using CampusFood.Api.Data;
using CampusFood.Api.Infrastructure;
using CampusFood.Api.Models;
using CampusFood.Api.Models.Entities;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CampusFood.Api.Controllers;

/// <summary>
/// The customer's cart: full CRUD with EF Core (Add / Update / Remove + SaveChangesAsync).
/// The rules are checked here for a clear message, and again by the database
/// (CHECK quantity 1-10, trigger trg_cart_items_check: customers only, item available).
/// </summary>
[ApiController]
[Route("api/cart")]
[Authorize(Roles = "customer")]
public sealed class CartController(CampusFoodContext db) : ControllerBase
{
    private const int MaxPerItem = 10;

    // GET /api/cart  ->  200 { lines: [ CartLineDto ], count, total }
    [HttpGet]
    public async Task<IActionResult> Get()
    {
        var userId = User.UserId();
        var lines = await db.CartItems
            .AsNoTracking()
            .Where(c => c.UserId == userId)
            .OrderBy(c => c.Item.Vendor.StallName).ThenBy(c => c.Item.ItemName)
            .Select(c => new CartLineDto(
                c.ItemId, c.Item.ItemName, c.Item.Price, c.Quantity, c.Quantity * c.Item.Price,
                c.Item.StockQty, c.Item.IsAvailable && !c.Item.IsArchived,
                c.Item.VendorId, c.Item.Vendor.StallName,
                c.Item.MenuItemPhoto != null
                    ? "/api/menu/" + c.ItemId + "/photo?v=" + c.Item.MenuItemPhoto.UploadedAt.Ticks
                    : c.Item.ImagePath != null ? "/" + c.Item.ImagePath : null))
            .ToListAsync();
        return Ok(new { lines, count = lines.Sum(l => l.Quantity), total = lines.Sum(l => l.LineTotal) });
    }

    // POST /api/cart  { itemId, quantity }  ->  201 (new line) | 200 (quantity added) | 400 | 404 | 409
    [HttpPost]
    public async Task<IActionResult> Add(AddToCartRequest req)
    {
        var userId = User.UserId();
        var item = await db.MenuItems.AsNoTracking()
            .Where(i => i.ItemId == req.ItemId && !i.IsArchived)
            .Select(i => new { i.ItemName, i.StockQty, i.IsAvailable })
            .FirstOrDefaultAsync();
        if (item is null)
        {
            return ApiErrors.Result(404, "Menu item not found.");
        }
        if (!item.IsAvailable)
        {
            return ApiErrors.Result(409, "This item is currently unavailable.");
        }

        var line = await db.CartItems.FindAsync(userId, req.ItemId);
        var newQty = (line?.Quantity ?? 0) + req.Quantity;
        if (newQty > MaxPerItem)
        {
            return ApiErrors.Result(400, $"You can order at most {MaxPerItem} of the same item.");
        }
        if (newQty > item.StockQty)
        {
            return ApiErrors.Result(409, $"Only {item.StockQty} serving(s) of {item.ItemName} left today.");
        }

        if (line is null)
        {
            db.CartItems.Add(new CartItem { UserId = userId, ItemId = req.ItemId, Quantity = req.Quantity });
            await db.SaveChangesAsync();   // INSERT INTO cart_items ... (the trigger checks it)
            return StatusCode(201, new { itemId = req.ItemId, quantity = newQty, message = $"{item.ItemName} added to your cart." });
        }
        line.Quantity = newQty;
        await db.SaveChangesAsync();       // UPDATE cart_items SET quantity = ...
        return Ok(new { itemId = req.ItemId, quantity = newQty, message = $"{item.ItemName}: {newQty} in your cart." });
    }

    // PUT /api/cart/{itemId}  { quantity }  ->  200 | 404 | 409
    [HttpPut("{itemId:int}")]
    public async Task<IActionResult> Update(int itemId, UpdateCartRequest req)
    {
        var line = await db.CartItems.Include(c => c.Item)
            .FirstOrDefaultAsync(c => c.UserId == User.UserId() && c.ItemId == itemId);
        if (line is null)
        {
            return ApiErrors.Result(404, "That item is not in your cart.");
        }
        if (req.Quantity > line.Item.StockQty)
        {
            return ApiErrors.Result(409, $"Only {line.Item.StockQty} serving(s) of {line.Item.ItemName} left today.");
        }
        line.Quantity = req.Quantity;
        await db.SaveChangesAsync();
        return Ok(new { itemId, quantity = line.Quantity });
    }

    // DELETE /api/cart/{itemId}  ->  204 | 404
    [HttpDelete("{itemId:int}")]
    public async Task<IActionResult> Remove(int itemId)
    {
        var line = await db.CartItems.FindAsync(User.UserId(), itemId);
        if (line is null)
        {
            return ApiErrors.Result(404, "That item is not in your cart.");
        }
        db.CartItems.Remove(line);
        await db.SaveChangesAsync();       // DELETE FROM cart_items ...
        return NoContent();
    }
}
