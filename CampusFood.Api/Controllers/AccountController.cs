using System.ComponentModel.DataAnnotations;
using System.Text.RegularExpressions;
using CampusFood.Api.Data;
using CampusFood.Api.Infrastructure;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace CampusFood.Api.Controllers;

public sealed record PasswordRequest(
    [Required(ErrorMessage = "Enter your current password.")] string Current,
    [Required(ErrorMessage = "Enter a new password.")] string New,
    [Required(ErrorMessage = "Confirm the new password.")] string Confirm);

/// <summary>Change your own password (sp_change_password stores the new bcrypt hash).</summary>
[ApiController]
[Route("api/account")]
[Authorize]
public sealed class AccountController(CampusFoodContext db, IConfiguration config) : ControllerBase
{
    // POST /api/account/password  { current, new, confirm }  ->  200 | 400 | 403 (demo)
    [HttpPost("password")]
    [EnableRateLimiting("auth")]
    public async Task<IActionResult> ChangePassword(PasswordRequest req)
    {
        if (config.GetValue<bool>("Demo:Enabled"))
        {
            return ApiErrors.Result(403, "Password changes are turned off in the demo, so the sample accounts keep working for everyone.");
        }
        var email = await db.ValueAsync<string>("SELECT email FROM vw_user_profile WHERE user_id = $1", User.UserId());
        var row = await db.CallAsync("sp_get_login", [email], outCount: 6);
        if (row[4] is not string hash || !BCrypt.Net.BCrypt.Verify(req.Current, hash))
        {
            return ApiErrors.Result(400, "Your current password is wrong.");
        }
        if (req.New.Length < 8 || req.New.Length > 72 || !Regex.IsMatch(req.New, "[A-Za-z]") || !Regex.IsMatch(req.New, @"\d"))
        {
            return ApiErrors.Result(400, "New password must be at least 8 characters with a letter and a number.");
        }
        if (req.New != req.Confirm)
        {
            return ApiErrors.Result(400, "The two new passwords do not match.");
        }
        await db.CallAsync("sp_change_password", [User.UserId(), BCrypt.Net.BCrypt.HashPassword(req.New, workFactor: 10)]);
        return Ok(new { message = "Password changed." });
    }
}

public sealed record OrderActionRequest(
    [Required] string Action,
    decimal? Amount,
    [MaxLength(200)] string? Reason);

/// <summary>
/// Order actions for the stall's queue and the admin's live orders. Who may do
/// what, and which status may follow which, is checked again by the stored
/// procedures and the orders trigger.
/// </summary>
[ApiController]
[Route("api/staff/orders")]
[Authorize(Roles = "vendor,admin")]
public sealed class StaffOrdersController(CampusFoodContext db) : ControllerBase
{
    // POST /api/staff/orders/{id}/action  { action, amount?, reason? }  ->  200 { message } | 400 | 409
    [HttpPost("{id:int}/action")]
    public async Task<IActionResult> Act(int id, OrderActionRequest req)
    {
        var actor = User.UserId();
        string message;
        switch (req.Action)
        {
            case "confirm_gcash":
                await db.CallAsync("sp_confirm_gcash", [id, actor]);
                message = $"Payment for order #{id} confirmed. You can start preparing it.";
                break;
            case "prepare":
                await db.CallAsync("sp_update_order_status", [id, actor, "Preparing"]);
                message = $"Order #{id} is now being prepared.";
                break;
            case "ready":
                await db.CallAsync("sp_update_order_status", [id, actor, "Ready"]);
                message = $"Order #{id} is ready for pickup. The customer can see it now.";
                break;
            case "complete":
                await db.CallAsync("sp_update_order_status", [id, actor, "Completed"]);
                message = $"Order #{id} completed.";
                break;
            case "unclaimed":
                await db.CallAsync("sp_update_order_status", [id, actor, "Unclaimed"]);
                message = $"Order #{id} marked Unclaimed.";
                break;
            case "collect_cash":
                if (req.Amount is not decimal given || given <= 0)
                {
                    return ApiErrors.Result(400, "Enter the amount of cash the customer handed over.");
                }
                var row = await db.CallAsync("sp_collect_cash", [id, actor, Math.Round(given, 2)], outCount: 1);
                message = $"Order #{id} paid and completed. Cash received ₱{given:N2} · give change ₱{Convert.ToDecimal(row[0] ?? 0m):N2}.";
                break;
            case "cancel":
                var reason = string.IsNullOrWhiteSpace(req.Reason) ? "Cancelled by the stall" : req.Reason.Trim();
                await db.CallAsync("sp_cancel_order", [id, actor, reason]);
                message = $"Order #{id} cancelled. Its items were returned to your stock.";
                break;
            default:
                return ApiErrors.Result(400, "Unknown action.");
        }
        return Ok(new { orderId = id, message });
    }

    // GET /api/staff/orders/{id}/receipt  ->  the customer's GCash screenshot | 404
    // Only the stall that received the order, or an admin.
    [HttpGet("{id:int}/receipt")]
    public async Task<IActionResult> Receipt(int id)
    {
        var row = User.IsInRole("admin")
            ? await db.RowAsync("SELECT mime_type, image_base64 FROM vw_payment_receipts WHERE order_id = $1", id)
            : await db.RowAsync("SELECT mime_type, image_base64 FROM vw_payment_receipts WHERE order_id = $1 AND vendor_id = $2", id, User.VendorId());
        if (row?["image_base64"] is not string b64 || row["mime_type"] is not string mime
            || mime is not ("image/jpeg" or "image/png" or "image/webp"))
        {
            return NotFound();
        }
        Response.Headers.CacheControl = "private, max-age=600";
        return File(Convert.FromBase64String(b64.Replace("\n", "")), mime);
    }
}
