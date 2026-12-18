using System;
using System.Collections.Generic;

namespace CampusFood.Api.Models.Entities;

/// <summary>
/// Campus food stalls
/// </summary>
public partial class Vendor
{
    public int VendorId { get; set; }

    public int OwnerUserId { get; set; }

    public string StallName { get; set; } = null!;

    public string Location { get; set; } = null!;

    public string GcashNumber { get; set; } = null!;

    public string GcashName { get; set; } = null!;

    public TimeOnly OpensAt { get; set; }

    public TimeOnly ClosesAt { get; set; }

    public bool IsOpen { get; set; }

    public DateTime? PausedUntil { get; set; }

    public short PrepMinutes { get; set; }

    public short? SlotCapacity { get; set; }

    public virtual ICollection<MenuItem> MenuItems { get; set; } = new List<MenuItem>();

    public virtual ICollection<Order> Orders { get; set; } = new List<Order>();

    public virtual User OwnerUser { get; set; } = null!;

    public virtual VendorGcashQr? VendorGcashQr { get; set; }
}
