using System;
using System.Collections.Generic;

namespace CampusFood.Api.Models.Entities;

/// <summary>
/// Items waiting in a customer cart
/// </summary>
public partial class CartItem
{
    public int UserId { get; set; }

    public int ItemId { get; set; }

    public int Quantity { get; set; }

    public DateTime AddedAt { get; set; }

    public virtual MenuItem Item { get; set; } = null!;

    public virtual User User { get; set; } = null!;
}
