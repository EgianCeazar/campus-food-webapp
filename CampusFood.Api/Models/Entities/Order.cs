using System;
using System.Collections.Generic;

namespace CampusFood.Api.Models.Entities;

/// <summary>
/// Customer orders
/// </summary>
public partial class Order
{
    public int OrderId { get; set; }

    public int UserId { get; set; }

    public int VendorId { get; set; }

    public string OrderStatus { get; set; } = null!;

    public decimal TotalAmount { get; set; }

    public DateTime PickupTime { get; set; }

    public string? CancelledBy { get; set; }

    public string? CancelReason { get; set; }

    public DateTime CreatedAt { get; set; }

    public DateTime UpdatedAt { get; set; }

    public virtual ICollection<OrderItem> OrderItems { get; set; } = new List<OrderItem>();

    public virtual Payment? Payment { get; set; }

    public virtual User User { get; set; } = null!;

    public virtual Vendor Vendor { get; set; } = null!;
}
