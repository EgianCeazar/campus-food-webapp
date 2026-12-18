using System;
using System.Collections.Generic;

namespace CampusFood.Api.Models.Entities;

/// <summary>
/// Accounts of customers, vendor staff and administrators
/// </summary>
public partial class User
{
    public int UserId { get; set; }

    public string? StudentNo { get; set; }

    public string FullName { get; set; } = null!;

    public string Email { get; set; } = null!;

    public string? MobileNo { get; set; }

    public string PasswordHash { get; set; } = null!;

    public string Role { get; set; } = null!;

    public bool IsActive { get; set; }

    public DateTime? PenaltyWaivedAt { get; set; }

    public DateTime CreatedAt { get; set; }

    public virtual ICollection<CartItem> CartItems { get; set; } = new List<CartItem>();

    public virtual ICollection<Order> Orders { get; set; } = new List<Order>();

    public virtual ICollection<Payment> Payments { get; set; } = new List<Payment>();

    public virtual Vendor? Vendor { get; set; }
}
