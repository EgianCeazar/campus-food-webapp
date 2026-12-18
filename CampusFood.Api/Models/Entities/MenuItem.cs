using System;
using System.Collections.Generic;

namespace CampusFood.Api.Models.Entities;

/// <summary>
/// Food and drinks offered by each stall
/// </summary>
public partial class MenuItem
{
    public int ItemId { get; set; }

    public int VendorId { get; set; }

    public int CategoryId { get; set; }

    public string ItemName { get; set; } = null!;

    public string? Description { get; set; }

    public decimal Price { get; set; }

    public int DailyServings { get; set; }

    public int StockQty { get; set; }

    public string? ImagePath { get; set; }

    public bool IsAvailable { get; set; }

    public bool IsArchived { get; set; }

    public virtual ICollection<CartItem> CartItems { get; set; } = new List<CartItem>();

    public virtual Category Category { get; set; } = null!;

    public virtual MenuItemPhoto? MenuItemPhoto { get; set; }

    public virtual ICollection<OrderItem> OrderItems { get; set; } = new List<OrderItem>();

    public virtual Vendor Vendor { get; set; } = null!;
}
