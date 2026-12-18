using CampusFood.Api.Data;
using CampusFood.Api.Infrastructure;
using CampusFood.Api.Models;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace CampusFood.Api.Controllers;

/// <summary>
/// The customer's orders. Reads use LINQ. Checkout, GCash payment and cancel
/// call the database's stored procedures, because they lock rows, move stock
/// and money, and must follow the concurrency design of the database.
/// </summary>
[ApiController]
[Route("api/orders")]
[Authorize(Roles = "customer")]
public sealed class OrdersController(CampusFoodContext db, IConfiguration config) : ControllerBase
{
    // GET /api/orders  ->  200 [ OrderDto ]  (newest first, last 30 days)
    [HttpGet]
    public async Task<IActionResult> GetMine()
    {
        var userId = User.UserId();
        var since = (await db.NowAsync()).AddDays(-30);
        var orders = await db.Orders.AsNoTracking()
            .Where(o => o.UserId == userId && o.CreatedAt >= since)
            .OrderByDescending(o => o.CreatedAt)
            .Select(OrderProjection.ToDto(includeCustomer: false))
            .ToListAsync();
        return Ok(orders);
    }

    // GET /api/orders/{id}  ->  200 OrderDto | 404 (also for someone else's order)
    [HttpGet("{id:int}")]
    public async Task<IActionResult> GetOne(int id)
    {
        var userId = User.UserId();
        var order = await db.Orders.AsNoTracking()
            .Where(o => o.OrderId == id && o.UserId == userId)
            .Select(OrderProjection.ToDto(includeCustomer: false))
            .FirstOrDefaultAsync();
        return order is null ? ApiErrors.Result(404, "Order not found.") : Ok(order);
    }

    // POST /api/orders  { vendorId, method, pickupTime }  ->  201 { orderId } | 400 | 409
    // sp_checkout turns this stall's cart lines into one order, in one
    // transaction with row locks, so two customers can never buy the last serving.
    [HttpPost]
    public async Task<IActionResult> Checkout(CheckoutRequest req)
    {
        var row = await db.CallAsync("sp_checkout",
            [User.UserId(), req.VendorId, req.Method, req.PickupTime!.Value], outCount: 1);
        var orderId = (int)row[0]!;
        return CreatedAtAction(nameof(GetOne), new { id = orderId },
            new { orderId, message = req.Method == "gcash"
                ? $"Order #{orderId} placed. Send your GCash payment within 15 minutes to keep it."
                : $"Order #{orderId} placed. Pay in cash when you pick it up." });
    }

    // POST /api/orders/{id}/gcash  { refNo, payerMobile, receipt? }  ->  200 | 400 | 404 | 409
    // The screenshot is stored in the database (payment_receipts); only the
    // stall and the admin can open it. The public demo never stores one.
    [HttpPost("{id:int}/gcash")]
    public async Task<IActionResult> SubmitGcash(int id, GcashRequest req)
    {
        string? mime = null, b64 = null;
        if (!string.IsNullOrEmpty(req.Receipt) && !config.GetValue<bool>("Demo:Enabled"))
        {
            (mime, b64, var error) = Uploads.Read(req.Receipt, 3 * 1024 * 1024, "screenshot");
            if (error is not null)
            {
                return ApiErrors.Result(400, error);
            }
        }
        await db.CallAsync("sp_submit_gcash", [id, User.UserId(), req.RefNo, req.PayerMobile, mime, b64]);
        return Ok(new { orderId = id, message = "Payment details sent. The stall will confirm your GCash payment shortly." });
    }

    // POST /api/orders/{id}/cancel  { reason? }  ->  200 | 404 | 409
    [HttpPost("{id:int}/cancel")]
    public async Task<IActionResult> Cancel(int id, CancelRequest req)
    {
        await db.CallAsync("sp_cancel_order", [id, User.UserId(), string.IsNullOrWhiteSpace(req.Reason) ? "Cancelled by customer" : req.Reason.Trim()]);
        return Ok(new { orderId = id, message = $"Order #{id} cancelled. Reserved items were returned to the stall." });
    }
}
