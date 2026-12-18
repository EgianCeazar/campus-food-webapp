using System.Linq.Expressions;
using CampusFood.Api.Models.Entities;

namespace CampusFood.Api.Models;

// JSON shapes the API returns. LINQ projects straight into these records, so
// EF Core selects only the columns listed here (never image bytes in a list).

public sealed record MenuItemDto(
    int ItemId, int VendorId, string ItemName, string? Description, decimal Price,
    int CategoryId, string CategoryName, int DailyServings, int StockQty,
    bool IsAvailable, string? ImageUrl)
{
    public static readonly Expression<Func<MenuItem, MenuItemDto>> FromEntity = i => new MenuItemDto(
        i.ItemId, i.VendorId, i.ItemName, i.Description, i.Price,
        i.CategoryId, i.Category.CategoryName, i.DailyServings, i.StockQty, i.IsAvailable,
        // A photo uploaded by the stall wins over the library picture.
        i.MenuItemPhoto != null
            ? "/api/menu/" + i.ItemId + "/photo?v=" + i.MenuItemPhoto.UploadedAt.Ticks
            : i.ImagePath != null ? "/" + i.ImagePath : null);
}

public sealed record CartLineDto(
    int ItemId, string ItemName, decimal Price, int Quantity, decimal LineTotal,
    int StockQty, bool IsAvailable, int VendorId, string StallName, string? ImageUrl);

public sealed record OrderLineDto(string ItemName, int Quantity, decimal UnitPrice, decimal LineTotal);

public sealed record OrderDto(
    int OrderId, int VendorId, string StallName, string Location, string? CustomerName,
    string Status, decimal Total, DateTime PickupTime, DateTime CreatedAt,
    string PaymentMethod, string PaymentStatus, string? GcashRefNo,
    decimal? AmountTendered, decimal? ChangeGiven,
    string? CancelledBy, string? CancelReason,
    string GcashNumber, string GcashName, bool StallHasQr,
    List<OrderLineDto> Lines);

public static class OrderProjection
{
    /// <summary>One order with its lines and payment. includeCustomer: the stall sees the customer's name.</summary>
    public static Expression<Func<Order, OrderDto>> ToDto(bool includeCustomer) => o => new OrderDto(
        o.OrderId, o.VendorId, o.Vendor.StallName, o.Vendor.Location,
        includeCustomer ? o.User.FullName : null,
        o.OrderStatus, o.TotalAmount, o.PickupTime, o.CreatedAt,
        o.Payment!.Method, o.Payment.PaymentStatus, o.Payment.GcashRefNo,
        o.Payment.AmountTendered, o.Payment.ChangeGiven,
        o.CancelledBy, o.CancelReason,
        o.Vendor.GcashNumber, o.Vendor.GcashName, o.Vendor.VendorGcashQr != null,
        o.OrderItems.OrderBy(l => l.Item.ItemName)
            .Select(l => new OrderLineDto(l.Item.ItemName, l.Quantity, l.UnitPrice, l.LineTotal ?? l.Quantity * l.UnitPrice))
            .ToList());
}
